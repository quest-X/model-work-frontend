import {AutoSaveService, buildPersistenceSignature} from '../AutoSaveService';
import {IndexedDBManager, StoredProjectData} from '../../utils/IndexedDBManager';
import {store} from '../../index';
import {QueueItemStatus, QueueItemType} from '../../store/queue/types';
import {LocalStorageManager} from '../../utils/LocalStorageManager';
import {AIStateStorageManager} from '../../utils/AIStateStorageManager';
import {TaskTracker} from '../TaskTracker';
import {ImageRepository} from '../../logic/imageRepository/ImageRepository';
import type {AppState} from '../../store';
import type {LabelRect} from '../../store/labels/types';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {Language} from '../../data/LanguageConfig';
import {LabelType} from '../../data/enums/LabelType';
import {ProjectType} from '../../data/enums/ProjectType';

const MEBIBYTE = 1024 * 1024;

const sizedFile = (
    name: string,
    size: number,
    type: string = 'image/jpeg',
    byte: number = 1,
): File => {
    const file = new File([new Uint8Array([byte])], name, {type, lastModified: 1});
    Object.defineProperties(file, {
        size: {value: size},
        arrayBuffer: {value: jest.fn().mockResolvedValue(new Uint8Array([byte]).buffer)},
    });
    return file;
};

const originalMethods = {
    saveProjectData: AutoSaveService['saveProjectData'],
    saveSettings: AutoSaveService['saveSettings'],
    saveAIState: AutoSaveService['saveAIState'],
    performSave: AutoSaveService['performSave'],
};
const mockMethod = <K extends keyof typeof originalMethods>(name: K) => {
    const mock = jest.fn<ReturnType<typeof originalMethods[K]>, Parameters<typeof originalMethods[K]>>();
    Object.defineProperty(AutoSaveService, name, {value: mock, writable: true, configurable: true});
    return mock;
};

const initialState = store.getState();
const annotation = (id: string, rect: LabelRect['rect']): LabelRect => ({
    id, rect, labelId: 'label-1', isVisible: true, isCreatedByAI: false,
    status: LabelStatus.ACCEPTED, suggestedLabel: '',
});

const emptyAIState = (): AppState['ai'] => ({
    ...initialState.ai,
    segmentationResults: [],
    imageSegmentationResults: new Map(),
    imageAIStates: new Map(),
});

const signatureState = (rectX: number = 1, labelName: string = 'steel', fps: number = 25): AppState => ({
    ...initialState,
    general: {
        ...initialState.general,
        language: Language.CHINESE,
        projectData: {name: 'mill', type: ProjectType.OBJECT_DETECTION},
        zoom: 1,
        imageDragMode: false,
        smartAnnotationActive: false,
    },
    labels: {
        ...initialState.labels,
        activeImageIndex: 0,
        activeLabelType: LabelType.RECT,
        labels: [{id: 'label-1', name: labelName, color: '#fff'}],
        imagesData: [{
            id: 'frame-0',
            loadStatus: false,
            isVisitedByRoboflowAPI: false,
            fileData: new File([], 'frame_000000.jpg', {type: 'image/jpeg'}),
            labelRects: [annotation('rect-1', {x: rectX, y: 2, width: 3, height: 4})],
            labelPoints: [],
            labelLines: [],
            labelPolygons: [],
            labelNameIds: ['label-1'],
        }],
    },
    video: {
        ...initialState.video,
        isVideoMode: true,
        activeVideoIndex: 0,
        activeVideo: {
            id: 'video-1',
            fileData: new File(['source'], 'source.mp4', {type: 'video/mp4'}),
            loadStatus: true,
            duration: 2,
            fps,
            totalFrames: 50,
            videoSize: {width: 1920, height: 1080},
            sessionId: 'runtime-only',
            currentFrame: 0, currentTime: 0, isPlaying: false, frames: new Map(),
        },
    },
    queue: {...initialState.queue, items: [], activeQueueItemId: null},
    ai: emptyAIState(),
});

describe('AutoSaveService durability', () => {
    afterEach(async () => {
        jest.restoreAllMocks();
        Object.assign(AutoSaveService, originalMethods);
        await AutoSaveService.drain();
        ImageRepository.clearAllCache();
        localStorage.clear();
        Object.assign(AutoSaveService, {
            inFlightSave: null,
            pendingSave: false,
            pendingForce: false,
            suspendDepth: 0,
            lastSavedSignatures: new Map(),
        });
    });

    it('includes annotation geometry, label properties, and video metadata in its signature', () => {
        const initial = buildPersistenceSignature(signatureState());

        expect(buildPersistenceSignature(signatureState(9))).not.toBe(initial);
        expect(buildPersistenceSignature(signatureState(1, 'coil'))).not.toBe(initial);
        expect(buildPersistenceSignature(signatureState(1, 'steel', 30))).not.toBe(initial);
    });

    it('persists an image-level depth map and treats its change as a new save', async () => {
        const state = signatureState();
        state.queue.activeQueueItemId = 'video-1';
        state.queue.items = [{id: 'video-1', name: 'video.mp4', type: QueueItemType.VIDEO,
            status: QueueItemStatus.COMPLETED, uploadedAt: 1, file: state.video.activeVideo.fileData}];
        const previous = buildPersistenceSignature(state);
        const samples = new Uint16Array(3840).fill(7);
        const depthEstimate = {preview: 'data:image/jpeg;base64,depth', modelName: 'yolo26n-depth.onnx',
            range: [1, 8] as [number, number], sourceWidth: 640, sourceHeight: 426,
            resultWidth: 640, resultHeight: 6, depthSamples: samples,
            visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65}};
        state.labels.imagesData[0].depthEstimate = depthEstimate;
        const withDepth = buildPersistenceSignature(state);
        expect(withDepth).not.toBe(previous);
        expect(withDepth.length).toBeLessThan(10000);
        state.labels.imagesData[0].depthEstimate = {...depthEstimate};
        expect(buildPersistenceSignature(state)).toBe(withDepth);
        const replacement = samples.slice();
        replacement[0] = 8;
        state.labels.imagesData[0].depthEstimate = {...depthEstimate, depthSamples: replacement};
        expect(buildPersistenceSignature(state)).not.toBe(withDepth);
        jest.spyOn(store, 'getState').mockReturnValue(state);
        const saveProject = jest.spyOn(IndexedDBManager, 'saveProject').mockResolvedValue(true);

        await AutoSaveService['saveProjectData']();

        const saved = saveProject.mock.calls[0][0];
        expect(saved.images[0].depthEstimate?.depthSamples).toBe(replacement);
        expect(saved.queueAnnotationSnapshots?.[0].frames[0].depthEstimate?.depthSamples).toBe(replacement);
    });

    it('persists zero-byte video frames as indexed annotation records and stores the source once', async () => {
        const placeholder = new File([], 'frame_000042.jpg', {type: 'image/jpeg'});
        const source = new File(['video-source'], 'coil.mp4', {type: 'video/mp4'});
        const state = signatureState();
        state.labels.imagesData = [{
            id: 'frame-42',
            isVisitedByRoboflowAPI: false,
            fileData: placeholder,
            loadStatus: true,
            labelRects: [annotation('rect-1', {x: 10, y: 20, width: 30, height: 40})],
            labelPoints: [],
            labelLines: [],
            labelPolygons: [],
            labelNameIds: ['label-1'],
        }];
        state.video.activeVideo.fileData = source;
        state.queue.activeQueueItemId = 'video-queue';
        state.queue.items = [{
            id: 'video-queue',
            name: 'coil.mp4',
            type: QueueItemType.VIDEO,
            file: source,
            videoSessionId: 'ephemeral-session',
            extractionMetadata: {
                fps: 25,
                duration: 2,
                totalFrames: 50,
                width: 1920,
                height: 1080,
            },
            status: QueueItemStatus.COMPLETED,
            uploadedAt: 1,
        }];
        jest.spyOn(store, 'getState').mockReturnValue(state);
        let savedProject: StoredProjectData | undefined;
        jest.spyOn(IndexedDBManager, 'saveProject').mockImplementation(async project => {
            savedProject = project;
            return true;
        });

        await AutoSaveService['saveProjectData']();

        expect(savedProject?.images).toHaveLength(1);
        expect(savedProject?.images[0]).toEqual(expect.objectContaining({
            id: 'frame-42',
            frameIndex: 0,
            isPlaceholder: true,
            labelRects: state.labels.imagesData[0].labelRects,
        }));
        expect((savedProject?.images[0].fileData as ArrayBuffer).byteLength).toBe(0);
        expect(savedProject?.videoRecovery).toEqual(expect.objectContaining({
            mode: 'on-demand',
            sourceQueueItemId: 'video-queue',
            sourceFile: source,
            sessionId: 'ephemeral-session',
        }));
        expect(savedProject?.queueItems?.[0].file).toBeUndefined();
        expect(savedProject?.queueItems?.[0].videoSessionId).toBeUndefined();
        expect(state.queue.items[0].videoSessionId).toBe('ephemeral-session');
        expect(state.queue.items[0].file).toBe(source);
    });

    it('never truncates non-video image bytes to satisfy the recovery budget', async () => {
        const state = signatureState();
        state.video = {...initialState.video, isVideoMode: false, activeVideo: null, activeVideoIndex: -1};
        state.labels.imagesData = [
            {...state.labels.imagesData[0], id: 'image-a', fileData: sizedFile('a.jpg', 300 * MEBIBYTE, 'image/jpeg', 1)},
            {...state.labels.imagesData[0], id: 'image-b', fileData: sizedFile('b.jpg', 300 * MEBIBYTE, 'image/jpeg', 2)},
        ];
        jest.spyOn(store, 'getState').mockReturnValue(state);
        let savedProject: StoredProjectData | undefined;
        jest.spyOn(IndexedDBManager, 'saveProject').mockImplementation(async value => {
            savedProject = value;
            return true;
        });

        await AutoSaveService['saveProjectData']();

        expect(savedProject?.images.map(image => image.fileData)).toEqual(
            state.labels.imagesData.map(image => image.fileData),
        );
        expect(savedProject?.images.every(image => !image.isPlaceholder)).toBe(true);
        state.labels.imagesData.forEach(image => expect(image.fileData.arrayBuffer).not.toHaveBeenCalled());
    });

    it('never truncates pre-extracted frames without a durable source or dataset', async () => {
        const state = signatureState();
        const missingSource = sizedFile('source.mp4', 0, 'video/mp4');
        const frames = [
            sizedFile('frame-0.jpg', 300 * MEBIBYTE, 'image/jpeg', 1),
            sizedFile('frame-1.jpg', 300 * MEBIBYTE, 'image/jpeg', 2),
        ];
        state.video.activeVideo.fileData = missingSource;
        state.video.activeVideo.preExtractedFrames = frames;
        state.labels.imagesData = frames.map((fileData, index) => ({
            ...state.labels.imagesData[0],
            id: `frame-${index}`,
            fileData,
        }));
        state.queue.activeQueueItemId = 'local-video';
        state.queue.items = [{
            id: 'local-video',
            name: 'source.mp4',
            type: QueueItemType.VIDEO,
            file: missingSource,
            extractedFrames: frames,
            status: QueueItemStatus.COMPLETED,
            uploadedAt: 1,
        }];
        jest.spyOn(store, 'getState').mockReturnValue(state);
        let savedProject: StoredProjectData | undefined;
        jest.spyOn(IndexedDBManager, 'saveProject').mockImplementation(async value => {
            savedProject = value;
            return true;
        });

        await AutoSaveService['saveProjectData']();

        expect(savedProject?.videoRecovery?.sourceFile).toBeUndefined();
        expect(savedProject?.images.every(image => !image.isPlaceholder)).toBe(true);
        expect(savedProject?.images.map(image => image.fileData)).toEqual(frames);
        frames.forEach(frame => expect(frame.arrayBuffer).not.toHaveBeenCalled());
    });

    it('stores an oversized video source once and only budgets its rebuildable frame cache', async () => {
        const state = signatureState();
        const source = sizedFile('source.mp4', 600 * MEBIBYTE, 'video/mp4');
        const frames = [
            sizedFile('frame-0.jpg', 300 * MEBIBYTE, 'image/jpeg', 1),
            sizedFile('frame-1.jpg', 300 * MEBIBYTE, 'image/jpeg', 2),
        ];
        state.video.activeVideo.fileData = source;
        state.labels.imagesData = frames.map((fileData, index) => ({
            ...state.labels.imagesData[0],
            id: `frame-${index}`,
            fileData,
        }));
        state.queue.activeQueueItemId = 'video-source';
        state.queue.items = [{
            id: 'video-source',
            name: 'source.mp4',
            type: QueueItemType.VIDEO,
            file: source,
            status: QueueItemStatus.COMPLETED,
            uploadedAt: 1,
        }];
        jest.spyOn(store, 'getState').mockReturnValue(state);
        let savedProject: StoredProjectData | undefined;
        jest.spyOn(IndexedDBManager, 'saveProject').mockImplementation(async value => {
            savedProject = value;
            return true;
        });

        await AutoSaveService['saveProjectData']();

        expect(savedProject?.videoRecovery?.sourceFile).toBe(source);
        expect(savedProject?.queueItems?.[0].file).toBeUndefined();
        expect(savedProject?.images.map(image => image.isPlaceholder)).toEqual([false, true]);
        expect(savedProject?.images[0].fileData).toBe(frames[0]);
        expect((savedProject?.images[1].fileData as ArrayBuffer).byteLength).toBe(0);
        frames.forEach(frame => expect(frame.arrayBuffer).not.toHaveBeenCalled());
        expect(source.arrayBuffer).not.toHaveBeenCalled();
    });

    it('includes inactive queue annotation caches without duplicating source bytes', async () => {
        const state = signatureState();
        state.video = {...initialState.video, isVideoMode: false, activeVideo: null, activeVideoIndex: -1};
        state.queue.activeQueueItemId = 'active-image';
        state.queue.items = [
            {
                id: 'active-image',
                name: 'active.jpg',
                type: QueueItemType.IMAGE,
                file: new File(['active'], 'active.jpg', {type: 'image/jpeg'}),
                status: QueueItemStatus.COMPLETED,
                uploadedAt: 1,
            },
            {
                id: 'inactive-image',
                name: 'inactive.jpg',
                type: QueueItemType.IMAGE,
                file: new File(['inactive'], 'inactive.jpg', {type: 'image/jpeg'}),
                status: QueueItemStatus.COMPLETED,
                uploadedAt: 2,
            },
        ];
        const inactiveFrame = {
            ...state.labels.imagesData[0],
            id: 'inactive-frame',
            fileData: state.queue.items[1].file,
            labelRects: [annotation('inactive-rect', {x: 7, y: 8, width: 9, height: 10})],
        };
        ImageRepository.saveFileCache('inactive-image', [inactiveFrame]);
        const initialSignature = buildPersistenceSignature(state);
        jest.spyOn(store, 'getState').mockReturnValue(state);
        let savedProject: StoredProjectData | undefined;
        jest.spyOn(IndexedDBManager, 'saveProject').mockImplementation(async value => {
            savedProject = value;
            return true;
        });

        await AutoSaveService['saveProjectData']();

        const inactiveSnapshot = savedProject?.queueAnnotationSnapshots?.find(
            snapshot => snapshot.queueItemId === 'inactive-image',
        );
        expect(inactiveSnapshot?.frames[0]).toEqual(expect.objectContaining({
            id: 'inactive-frame',
            frameIndex: 0,
            labelRects: inactiveFrame.labelRects,
        }));
        expect(inactiveSnapshot?.frames[0]).not.toHaveProperty('fileData');
        expect(savedProject?.queueItems?.[1].file).toBe(state.queue.items[1].file);

        ImageRepository.saveFileCache('inactive-image', [{
            ...inactiveFrame,
            labelRects: [{...inactiveFrame.labelRects[0], rect: {x: 70, y: 8, width: 9, height: 10}}],
        }]);
        expect(buildPersistenceSignature(state)).not.toBe(initialSignature);
    });

    it('does not advance lightweight save timestamps when the project commit fails', async () => {
        const state = signatureState();
        localStorage.setItem('make-sense-project-settings', JSON.stringify({
            language: Language.CHINESE,
            projectName: 'previous',
            lastSaved: 123,
            zoom: 1,
            imageDragMode: false,
            smartAnnotationActive: false,
            currentImageIndex: 0,
            activeLabelType: LabelType.RECT,
        }));
        jest.spyOn(store, 'getState').mockReturnValue(state);
        jest.spyOn(TaskTracker, 'startTask').mockReturnValue({
            id: 'save-task', update: jest.fn(), cancel: jest.fn(),
            complete: jest.fn(),
            fail: jest.fn(),
        });
        mockMethod('saveProjectData').mockResolvedValue(false);
        const saveSettings = mockMethod('saveSettings');
        const saveAIState = mockMethod('saveAIState');

        await AutoSaveService['performSave'](true);

        expect(saveSettings).not.toHaveBeenCalled();
        expect(saveAIState).not.toHaveBeenCalled();
        expect(LocalStorageManager.getLastSavedTime()).toBe(123);
        expect(AIStateStorageManager.getLastSavedTime()).toBe(0);
        expect(AutoSaveService['lastSavedSignatures'].size).toBe(0);
    });

    it('blocks a batch switch until the current snapshot has committed', async () => {
        const state = signatureState();
        jest.spyOn(store, 'getState').mockReturnValue(state);
        jest.spyOn(TaskTracker, 'startTask').mockReturnValue({
            id: 'save-task', update: jest.fn(), cancel: jest.fn(),
            complete: jest.fn(), fail: jest.fn(),
        });
        const saveProject = mockMethod('saveProjectData').mockResolvedValue(false);
        mockMethod('saveSettings').mockResolvedValue();
        mockMethod('saveAIState').mockResolvedValue();

        await expect(AutoSaveService.ensureCurrentStateSaved()).rejects.toThrow('保存当前批次失败');
        expect(AutoSaveService['lastSavedSignatures'].size).toBe(0);

        saveProject.mockResolvedValue(true);
        await expect(AutoSaveService.ensureCurrentStateSaved()).resolves.toBeUndefined();
        expect(AutoSaveService['lastSavedSignatures'].get(IndexedDBManager.getWorkspaceId()))
            .toBe(buildPersistenceSignature(state));
    });

    it('reuses an unchanged committed snapshot and saves again for a different workspace', async () => {
        let state = signatureState();
        jest.spyOn(store, 'getState').mockImplementation(() => state);
        let workspaceId = 'first';
        jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockImplementation(() => workspaceId);
        jest.spyOn(TaskTracker, 'startTask').mockReturnValue({
            id: 'save-task', update: jest.fn(), cancel: jest.fn(), complete: jest.fn(), fail: jest.fn(),
        });
        const saveProject = mockMethod('saveProjectData').mockResolvedValue(true);
        mockMethod('saveSettings').mockResolvedValue();
        mockMethod('saveAIState').mockResolvedValue();

        await AutoSaveService.ensureCurrentStateSaved();
        await AutoSaveService.ensureCurrentStateSaved();
        expect(saveProject).toHaveBeenCalledTimes(1);

        workspaceId = 'second';
        await AutoSaveService.ensureCurrentStateSaved();
        expect(saveProject).toHaveBeenCalledTimes(2);

        workspaceId = 'first';
        await AutoSaveService.ensureCurrentStateSaved();
        expect(saveProject).toHaveBeenCalledTimes(2);

        state = signatureState(9);
        await AutoSaveService.ensureCurrentStateSaved();
        expect(saveProject).toHaveBeenCalledTimes(3);
    });

    it('serializes overlapping save requests and coalesces them into one newer write', async () => {
        const releases: Array<() => void> = [];
        let active = 0;
        let maxActive = 0;
        const performSave = mockMethod('performSave')
            .mockImplementation(async () => {
                active++;
                maxActive = Math.max(maxActive, active);
                await new Promise<void>(resolve => releases.push(resolve));
                active--;
            });

        const first = AutoSaveService.saveCurrentState();
        await Promise.resolve();
        const second = AutoSaveService.saveCurrentState();
        const third = AutoSaveService.saveCurrentState(true);
        expect(performSave).toHaveBeenCalledTimes(1);

        releases.shift()?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(performSave).toHaveBeenCalledTimes(2);
        expect(performSave.mock.calls[1][0]).toBe(true);

        releases.shift()?.();
        await Promise.all([first, second, third]);
        expect(maxActive).toBe(1);
        expect(performSave).toHaveBeenCalledTimes(2);
    });

    it('drops queued save work across a suspend and drain boundary', async () => {
        let release: (() => void) | undefined;
        const performSave = mockMethod('performSave')
            .mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));

        void AutoSaveService.saveCurrentState();
        await Promise.resolve();
        void AutoSaveService.saveCurrentState(true);
        AutoSaveService.suspend();
        release?.();
        await AutoSaveService.drain();
        AutoSaveService.resume();
        await Promise.resolve();

        expect(performSave).toHaveBeenCalledTimes(1);
    });
});
