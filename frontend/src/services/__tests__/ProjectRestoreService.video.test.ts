import {ProjectRestoreService} from '../ProjectRestoreService';
import {FrameExtractorService} from '../FrameExtractorService';
import {IndexedDBManager, StoredProjectData} from '../../utils/IndexedDBManager';
import {ImageRepository} from '../../logic/imageRepository/ImageRepository';
import {EditorModel} from '../../staticModels/EditorModel';
import type {LabelRect, LabelsActionTypes} from '../../store/labels/types';
import type {VideoActionTypes} from '../../store/video/types';
import type {QueueActionTypes} from '../../store/queue/types';
import {Action} from '../../store/Actions';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {QueueItemStatus, QueueItemType} from '../../store/queue/types';
import {ProjectType} from '../../data/enums/ProjectType';

jest.mock('../../demo/DemoMode', () => ({
    ...jest.requireActual('../../demo/DemoMode'),
    isDemoMode: false,
}));
const mockDemo = jest.requireMock<{isDemoMode: boolean}>('../../demo/DemoMode');

type RestoreAction = LabelsActionTypes | VideoActionTypes | QueueActionTypes;
const mockDispatch = jest.fn<void, [RestoreAction]>();

const rectangle = (id: string): LabelRect => ({
    id, labelId: 'hot', rect: {x: 1, y: 2, width: 3, height: 4},
    isVisible: true, isCreatedByAI: false, status: LabelStatus.ACCEPTED, suggestedLabel: '',
});

jest.mock('../../index', () => ({
    store: {
        dispatch: (action: RestoreAction) => mockDispatch(action),
        getState: () => ({general: {projectData: {
            type: ProjectType.OBJECT_DETECTION,
            name: 'default-project',
        }}}),
    },
}));

jest.mock('../FrameExtractorService', () => ({
    FrameExtractorService: {
        openSession: jest.fn(),
        fetchFrameRange: jest.fn(),
    },
}));

jest.mock('../../logic/imageRepository/ImageRepository', () => ({
    ImageRepository: {
        setActiveFileId: jest.fn(),
        saveFileCache: jest.fn(),
    },
}));

const metadata = {
    fps: 25,
    duration: 0.12,
    totalFrames: 3,
    width: 1920,
    height: 1080,
};

const storedFrame = (frameIndex: number, annotated: boolean = false) => ({
    id: `frame-id-${frameIndex}`,
    frameIndex,
    isPlaceholder: true,
    fileName: `frame_${String(frameIndex).padStart(6, '0')}.jpg`,
    fileData: new ArrayBuffer(0),
    fileType: 'image/jpeg',
    loadStatus: true,
    labelRects: annotated ? [rectangle('rect-2')] : [],
    labelPoints: [],
    labelLines: [],
    labelPolygons: [],
    labelNameIds: annotated ? ['hot'] : [],
});

const videoProject = (
    sourceFile?: File,
): StoredProjectData => ({
    id: 'workspace:test',
    workspaceId: 'test',
    images: [storedFrame(2, true), storedFrame(0)],
    labelNames: [{id: 'hot', name: 'hot'}],
    currentImageIndex: 2,
    lastModified: 10,
    version: '3.0.0-recovery',
    isVideoProject: true,
    extractionMetadata: metadata,
    videoRecovery: {
        mode: 'on-demand',
        sourceQueueItemId: 'video-queue',
        sourceFile,
        metadata,
    },
    queueItems: [{
        id: 'video-queue',
        name: 'coil.mp4',
        type: QueueItemType.VIDEO,
        extractionMetadata: metadata,
        status: QueueItemStatus.COMPLETED,
        uploadedAt: 1,
    }],
    activeQueueItemId: 'video-queue',
});

const dispatchedAction = <T extends RestoreAction['type']>(type: T) =>
    mockDispatch.mock.calls.map(call => call[0]).find(
        (action): action is Extract<RestoreAction, {type: T}> => action.type === type,
    );

describe('ProjectRestoreService video durability', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        EditorModel.videoSessionId = '';
        EditorModel.videoFrameFiles = [];
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('migrates a shared label list by dataset without assigning unrelated legacy labels', async () => {
        const {MNIST160_EXAMPLE_ID} = await import('../../demo/DemoInferenceCatalog');
        const digit = {id: 'zero', name: '0'};
        const ocr = {id: 'hot', name: 'OCR text'};
        const unassigned = {id: 'unknown', name: 'Unused old class'};
        const sample = {
            id: MNIST160_EXAMPLE_ID, name: 'mnist160', type: QueueItemType.FOLDER,
            files: [new File(['pixels'], '0.png')], status: QueueItemStatus.COMPLETED, uploadedAt: 2,
        };
        const project = videoProject(new File(['video'], 'coil.mp4', {type: 'video/mp4'}));
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue({
            ...project,
            queueItems: [...project.queueItems, sample],
            labelNames: [digit, ocr, unassigned],
        });
        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        const {items} = dispatchedAction(Action.ADD_QUEUE_ITEMS).payload;
        expect(items.find(item => item.id === project.activeQueueItemId)?.labelNames).toEqual([ocr]);
        const digits = items.find(item => item.id === sample.id)?.labelNames;
        expect(digits?.map(label => label.name)).toEqual('0123456789'.split(''));
        expect(digits?.[0]).toEqual(digit);
        expect(dispatchedAction(Action.UPDATE_LABEL_NAMES).payload).toEqual({
            labels: [ocr], legacyLabelNames: [unassigned],
        });
    });

    it('reopens the original video and preserves sparse frame indices and annotations', async () => {
        const source = new File(['video'], 'coil.mp4', {type: 'video/mp4'});
        const inactiveSource = new File(['image'], 'inactive.jpg', {type: 'image/jpeg'});
        const project = videoProject(source);
        const depthEstimate = {preview: 'data:image/jpeg;base64,depth', modelName: 'yolo26n-depth.onnx',
            range: [1, 8] as [number, number], sourceWidth: 640, sourceHeight: 426,
            resultWidth: 640, resultHeight: 426,
            visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65}};
        project.images[0].depthEstimate = depthEstimate;
        project.queueItems?.push({
            id: 'inactive-image',
            name: 'inactive.jpg',
            type: QueueItemType.IMAGE,
            file: inactiveSource,
            status: QueueItemStatus.COMPLETED,
            uploadedAt: 2,
        });
        project.queueAnnotationSnapshots = [{
            queueItemId: 'inactive-image',
            frames: [{
                id: 'inactive-frame',
                frameIndex: 0,
                fileName: 'inactive.jpg',
                fileType: 'image/jpeg',
                loadStatus: true,
                labelRects: [rectangle('inactive-rect')],
                labelPoints: [],
                labelLines: [],
                labelPolygons: [],
                labelNameIds: ['hot'],
                depthEstimate,
            }],
        }];
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(project);
        (FrameExtractorService.openSession as jest.Mock).mockResolvedValue({
            ...metadata,
            sessionId: 'fresh-session',
        });

        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        expect(FrameExtractorService.openSession).toHaveBeenCalledWith(source);
        const imageAction = dispatchedAction(Action.UPDATE_IMAGES_DATA);
        expect(imageAction.payload.imageData).toHaveLength(3);
        expect(imageAction.payload.imageData[0].id).toBe('frame-id-0');
        expect(imageAction.payload.imageData[1].fileData.name).toBe('frame_000001.jpg');
        expect(imageAction.payload.imageData[2]).toEqual(expect.objectContaining({
            id: 'frame-id-2',
            labelRects: [expect.objectContaining({id: 'rect-2'})],
            depthEstimate,
        }));

        const videoAction = dispatchedAction(Action.ADD_VIDEO_DATA);
        expect(videoAction.payload.videoData).toEqual(expect.objectContaining({
            id: 'video-queue',
            fileData: source,
            sessionId: 'fresh-session',
            currentFrame: 2,
        }));
        const queueAction = dispatchedAction(Action.ADD_QUEUE_ITEMS);
        expect(queueAction.payload.items[0]).toEqual(expect.objectContaining({
            id: 'video-queue',
            videoSessionId: 'fresh-session',
            file: source,
        }));
        expect(ImageRepository.saveFileCache).toHaveBeenCalledWith(
            'video-queue',
            expect.arrayContaining([expect.objectContaining({id: 'frame-id-2'})]),
        );
        expect(ImageRepository.saveFileCache).toHaveBeenCalledWith(
            'inactive-image',
            [expect.objectContaining({
                id: 'inactive-frame',
                fileData: inactiveSource,
                labelRects: [expect.objectContaining({id: 'inactive-rect'})],
                depthEstimate,
            })],
        );
        expect(EditorModel.videoSessionId).toBe('fresh-session');
    });

    it('falls back to browser playback when the engine cannot reopen a local source', async () => {
        const source = new File(['video'], 'coil.mp4', {type: 'video/mp4'});
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(videoProject(source));
        (FrameExtractorService.openSession as jest.Mock).mockRejectedValue(new Error('engine offline'));
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        const videoAction = dispatchedAction(Action.ADD_VIDEO_DATA);
        expect(videoAction.payload.videoData.fileData).toBe(source);
        expect(videoAction.payload.videoData.sessionId).toBeUndefined();
        expect(videoAction.payload.videoData.preExtractedFrames).toBeUndefined();
    });

    it('restores older demo video projects from the original file without uploading it', async () => {
        mockDemo.isDemoMode = true;
        try {
            const source = new File(['video'], 'coil.mp4', {type: 'video/mp4'});
            jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(videoProject(source));

            await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

            expect(FrameExtractorService.openSession).not.toHaveBeenCalled();
            const restored = dispatchedAction(Action.ADD_VIDEO_DATA).payload.videoData;
            expect(restored.fileData).toBe(source);
            expect(restored.sessionId).toBeUndefined();
            const images = dispatchedAction(Action.UPDATE_IMAGES_DATA).payload.imageData;
            expect(images[2].labelRects).toEqual([expect.objectContaining({id: 'rect-2'})]);
            expect(dispatchedAction(Action.SELECT_ALL_IMAGES).payload.selectAll).toBe(false);
        } finally {
            mockDemo.isDemoMode = false;
        }
    });

    it('reconciles the restored timeline to freshly probed video metadata', async () => {
        const source = new File(['video'], 'coil.mp4', {type: 'video/mp4'});
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(videoProject(source));
        (FrameExtractorService.openSession as jest.Mock).mockResolvedValue({
            ...metadata,
            totalFrames: 4,
            sessionId: 'fresh-session',
        });

        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        const imageAction = dispatchedAction(Action.UPDATE_IMAGES_DATA);
        expect(imageAction.payload.imageData).toHaveLength(4);
        expect(imageAction.payload.imageData[2]).toEqual(expect.objectContaining({
            id: 'frame-id-2',
            labelRects: [expect.objectContaining({id: 'rect-2'})],
        }));
        expect(imageAction.payload.imageData[3].fileData.name).toBe('frame_000003.jpg');
    });

    it('rebuilds a video timeline from durable metadata when a transient save had no frames', async () => {
        const source = new File(['video'], 'coil.mp4', {type: 'video/mp4'});
        const project = videoProject(source);
        project.images = [];
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(project);
        (FrameExtractorService.openSession as jest.Mock).mockResolvedValue({
            ...metadata,
            sessionId: 'fresh-session',
        });

        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        const imageAction = dispatchedAction(Action.UPDATE_IMAGES_DATA);
        expect(imageAction.payload.imageData).toHaveLength(metadata.totalFrames);
        expect(imageAction.payload.imageData.map(image => image.fileData.name)).toEqual([
            'frame_000000.jpg',
            'frame_000001.jpg',
            'frame_000002.jpg',
        ]);
    });

    it('restores an active image from its queue annotation journal when the active list was empty', async () => {
        const source = new File(['image'], 'active.jpg', {type: 'image/jpeg'});
        const project: StoredProjectData = {
            id: 'workspace:image',
            images: [],
            labelNames: [{id: 'hot', name: 'hot'}],
            currentImageIndex: 0,
            lastModified: 20,
            version: '3.0.0-recovery',
            queueItems: [{
                id: 'active-image',
                name: 'active.jpg',
                type: QueueItemType.IMAGE,
                file: source,
                status: QueueItemStatus.COMPLETED,
                uploadedAt: 1,
            }],
            activeQueueItemId: 'active-image',
            queueAnnotationSnapshots: [{
                queueItemId: 'active-image',
                frames: [{
                    id: 'active-frame',
                    frameIndex: 0,
                    fileName: 'active.jpg',
                    fileType: 'image/jpeg',
                    loadStatus: true,
                    labelRects: [rectangle('active-rect')],
                    labelPoints: [],
                    labelLines: [],
                    labelPolygons: [],
                    labelNameIds: ['hot'],
                }],
            }],
        };
        jest.spyOn(IndexedDBManager, 'loadProject').mockResolvedValue(project);

        await expect(ProjectRestoreService.restoreProject()).resolves.toBe(true);

        const imageAction = dispatchedAction(Action.UPDATE_IMAGES_DATA);
        expect(imageAction.payload.imageData).toEqual([
            expect.objectContaining({
                id: 'active-frame',
                fileData: source,
                labelRects: [expect.objectContaining({id: 'active-rect'})],
            }),
        ]);
    });
});
