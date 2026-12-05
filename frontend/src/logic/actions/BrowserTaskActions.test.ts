import type {Results} from '@ultralytics/yolo';
import configureStore from '../../configureStore';
import {store} from '../../index';
import {ImageDataUtil} from '../../utils/ImageDataUtil';
import {FileUtil} from '../../utils/FileUtil';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {updateActiveImageIndex, updateActiveLabelType, updateActiveLabelViewType, updateImageData, updateImageDataById} from '../../store/labels/actionCreators';
import {toggleImageSegmentationLabelsVisibility} from '../../store/ai/actionCreators';
import {LabelType} from '../../data/enums/LabelType';
import {LabelUtil} from '../../utils/LabelUtil';
import {EditorModel} from '../../staticModels/EditorModel';
import {addVideoData, updateVideoMode} from '../../store/video/actionCreators';
import {BROWSER_DIGIT_MODEL, MNIST160_EXAMPLE_ID} from '../../demo/DemoInferenceCatalog';
import {runBrowserYolo} from '../../demo/BrowserYoloClient';
import type {PreparedBrowserImage} from '../../demo/BrowserImagePreparation';
import type {BrowserDigitResult} from '../../demo/BrowserDigitClassifier';
import {setActiveQueueItem} from '../../store/queue/actionCreators';
import {predictBrowserTask} from '../../demo/BrowserObjectDetector';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';
import {obbCorners, runBrowserTask} from './BrowserTaskActions';

jest.mock('@ultralytics/yolo', () => ({annotate: jest.fn()}), {virtual: true});

jest.mock('../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));
jest.mock('../../demo/BrowserObjectDetector', () => ({
    ...jest.requireActual('../../demo/BrowserObjectDetector'), predictBrowserTask: jest.fn(),
}));

jest.mock('../../demo/BrowserYoloClient', () => ({runBrowserYolo: jest.fn()}));

it('writes a single editable digit box and preserves corrections on repeated MNIST160 inference', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const manual = LabelUtil.createLabelRect('manual', {x: 1, y: 1, width: 2, height: 2});
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'digit.png')),
        labelRects: [manual]};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['image']));
    const render = jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    const result = {classification: {digit: 0, confidence: .988}, bounds: {x: 6, y: 4, width: 10, height: 20}};
    const classifyDigit = runBrowserYolo as (request: {kind: 'digit'; blob: Blob}) => Promise<BrowserDigitResult>;
    jest.mocked(classifyDigit).mockImplementation(async () => result);
    try {
        await expect(runBrowserTask(image, BROWSER_DIGIT_MODEL)).resolves.toMatchObject({digitAnnotation: false});
        expect(testStore.getState().labels.imagesData[0].labelRects).toEqual([manual]);
        testStore.dispatch(setActiveQueueItem(MNIST160_EXAMPLE_ID));

        await expect(runBrowserTask(image, BROWSER_DIGIT_MODEL)).resolves.toMatchObject({digitAnnotation: true});
        const {imagesData: [saved], labels, activeLabelType} = testStore.getState().labels;
        expect(labels.map(label => label.name)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
        expect(activeLabelType).toBe(LabelType.RECT);
        expect(render).toHaveBeenCalled();
        const box = saved.labelRects[1];
        expect(box).toMatchObject({labelId: labels[0].id, rect: result.bounds, confidence: .988, isCreatedByAI: true});

        const corrected = {...box, labelId: labels[9].id, rect: {...box.rect, x: 7}};
        testStore.dispatch(updateImageDataById(image.id, {...saved, labelRects: [manual, corrected]}));
        await runBrowserTask(image, BROWSER_DIGIT_MODEL);
        expect(testStore.getState().labels.imagesData[0].labelRects).toEqual([manual, corrected]);
    } finally {
        jest.restoreAllMocks();
    }
});

it('converts OBB center, size, and radians into a four-point polygon', () => {
    const box = {x: 10, y: 20, w: 4, h: 2, angle: 0} as Parameters<typeof obbCorners>[0];
    expect(obbCorners(box)).toEqual([[8, 19], [12, 19], [12, 21], [8, 21]]);
    const turned = obbCorners({...box, angle: Math.PI / 2}, 2, 3);
    turned.forEach(([x, y], index) => {
        expect(x).toBeCloseTo([22, 22, 18, 18][index]);
        expect(y).toBeCloseTo([54, 66, 66, 54][index]);
    });
});

it('keeps one Pose result per model and records all keypoint scores for the main canvas', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'pose.jpg')),
        id: 'pose-image', labelRects: [LabelUtil.createLabelRect('manual', {x: 1, y: 1, width: 2, height: 2})]};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateActiveLabelViewType(LabelType.RECT));
    testStore.dispatch(updateActiveLabelType(LabelType.RECT));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['image']));
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    const originalCreateImageBitmap = global.createImageBitmap;
    global.createImageBitmap = jest.fn().mockResolvedValue({width: 100, height: 100, close: jest.fn()});
    jest.mocked(predictBrowserTask).mockResolvedValue({task: 'pose', boxes: [{
        x1: 10, y1: 10, x2: 60, y2: 80, cls: 0, name: 'person', conf: .925,
    }], keypoints: [{points: [[20, 20, .9], [30, 20, .1], [40, 30, .8]]}]} as Results);

    try {
        const first = await runBrowserTask(image, 'yolo26n-pose.onnx');
        await runBrowserTask(image, 'yolo26n-pose.onnx');
        const state = testStore.getState();
        const saved = state.labels.imagesData[0];
        expect(first.preview).toBeUndefined();
        expect(state.labels.activeLabelViewType).toBe(LabelType.ALL);
        expect(state.labels.activeLabelType).toBe(LabelType.ALL);
        expect(saved.labelRects).toHaveLength(2);
        expect(saved.labelRects[0].isCreatedByAI).toBe(false);
        expect(saved.labelRects[1].poseKeypoints).toHaveLength(3);
        expect(saved.labelRects[1].poseKeypoints?.[1].confidence).toBe(.1);
        expect(saved.labelPoints).toHaveLength(2);
        expect(saved.labelPoints.every(point => point.poseGroupId === saved.labelRects[1].poseGroupId)).toBe(true);
    } finally {
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});

it('saves a selected background image without replacing the active image', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const images = ['active.jpg', 'selected.jpg'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['image'], name)));
    testStore.dispatch(updateImageData(images));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    EditorModel.playbackImageData = images[0];
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['image']));
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    const originalCreateImageBitmap = global.createImageBitmap;
    global.createImageBitmap = jest.fn().mockResolvedValue({width: 100, height: 100, close: jest.fn()});
    jest.mocked(predictBrowserTask).mockResolvedValue({task: 'pose', boxes: [], keypoints: []} as unknown as Results);

    try {
        await expect(runBrowserTask(images[1], 'yolo26n-pose.onnx')).resolves.toMatchObject({title: 'Pose：0 人'});
        expect(testStore.getState().labels.activeImageIndex).toBe(0);
        expect(testStore.getState().labels.imagesData.map(image => image.id)).toEqual(images.map(image => image.id));
        expect(testStore.getState().ai.imageAIStates.get(images[1].id)?.inferenceHistory).toHaveLength(1);
        expect(EditorModel.playbackImageData?.id).toBe(images[0].id);
        expect(EditorActions.fullRender).not.toHaveBeenCalled();
    } finally {
        EditorModel.playbackImageData = null;
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});

it('saves editable masks to the requested video frame while playback advances', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const manualRect = LabelUtil.createLabelRect('manual', {x: 0, y: 0, width: 1, height: 1});
    const previousSegmentBox = {...LabelUtil.createLabelRect('cat', {x: 1, y: 1, width: 8, height: 9}),
        isCreatedByAI: true, annotationModel: 'yolo26n-seg.onnx'};
    const manualPolygon = LabelUtil.createLabelPolygon('manual', [
        {x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1},
    ]);
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['frame'], 'frame.jpg')),
        id: 'segment-frame', labelRects: [manualRect, previousSegmentBox], labelPolygons: [manualPolygon]};
    const nextFrame = ImageDataUtil.createImageDataFromFileData(new File(['next'], 'next.jpg'));
    testStore.dispatch(updateImageData([image, nextFrame]));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    testStore.dispatch(addVideoData({id: 'video', fileData: new File(['video'], 'clip.mp4'),
        loadStatus: true, duration: 2 / 30, fps: 30, totalFrames: 2, videoSize: {width: 12, height: 12},
        currentFrame: 0, currentTime: 0, isPlaying: true, frames: new Map()}));
    testStore.dispatch(updateActiveLabelViewType(LabelType.RECT));
    EditorModel.playbackImageData = image;
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['frame']));
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    const originalCreateImageBitmap = global.createImageBitmap;
    global.createImageBitmap = jest.fn().mockResolvedValue({width: 12, height: 12, close: jest.fn()});
    const masks = new Uint8Array(12 * 12 * 4);
    const paint = (x: number, y: number, color: [number, number, number]) => {
        const offset = (y * 12 + x) * 4;
        masks.set([...color, 128], offset);
    };
    for (let y = 2; y < 7; y++) for (let x = 6; x < 10; x++) paint(x, y, [0, 255, 0]);
    for (let y = 2; y < 9; y++) for (let x = 2; x < 4; x++) paint(x, y, [255, 0, 0]);
    for (let y = 7; y < 9; y++) for (let x = 2; x < 8; x++) paint(x, y, [255, 0, 0]);
    const results = {task: 'segment', width: 12, height: 12,
        boxes: [
            {x1: 1, y1: 1, x2: 9, y2: 10, cls: 0, name: 'cat', conf: .9, color: '#ff0000'},
            {x1: 5, y1: 1, x2: 11, y2: 8, cls: 1, name: 'chair', conf: .8, color: '#00ff00'},
        ], masks} as Results;
    jest.mocked(predictBrowserTask).mockResolvedValue(results).mockImplementationOnce(async () => {
        testStore.dispatch(updateActiveImageIndex(1));
        EditorModel.playbackImageData = nextFrame;
        return results;
    });

    try {
        const outcome = await runBrowserTask(image, 'yolo26n-seg.onnx');
        const state = testStore.getState();
        const saved = state.labels.imagesData[0];
        expect(outcome.title).toBe('分割：2 个目标');
        expect(state.labels.activeLabelViewType).toBe(LabelType.POLYGON);
        expect(saved.labelRects).toEqual([manualRect]);
        expect(saved.labelPolygons).toHaveLength(3);
        expect(saved.labelPolygons[1].vertices.length).toBeGreaterThan(4);
        expect(EditorModel.playbackImageData).toBe(nextFrame);
        expect(state.labels.activeImageIndex).toBe(1);
        expect(state.video.activeVideo.isPlaying).toBe(true);
        expect(state.ai.imageSegmentationResults.get(image.id)?.every(result => !!result.mask)).toBe(true);
        expect(state.ai.imageSegmentationResults.get(image.id)?.[0].modelName).toBe('yolo26n-seg.onnx');

        await runBrowserTask(image, 'yolo26n-seg.onnx');
        const repeated = testStore.getState().labels.imagesData[0];
        expect(repeated.labelPolygons).toHaveLength(3);
        expect(repeated.labelPolygons[0]).toBe(manualPolygon);
        expect(repeated.labelPolygons.filter(polygon => polygon.extra?.browserSegmentationModel === 'yolo26n-seg.onnx'))
            .toHaveLength(2);
    } finally {
        EditorModel.playbackImageData = null;
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});

it.each([false, true])('preserves result order with a prepared depth input supplied = %s', async (prefetch) => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'depth.jpg')),
        id: 'depth-image'};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    const source = new Blob(['image']);
    const resized = new Blob(['resized']);
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(source);
    const prepareDepth = runBrowserYolo as (request: {kind: 'prepare-depth'; blob: Blob}) => Promise<PreparedBrowserImage>;
    const prepared = {
        blob: resized, sourceWidth: 1920, sourceHeight: 1080, scaleX: 1.5, scaleY: 1.5,
    };
    jest.mocked(prepareDepth).mockClear();
    if (!prefetch) jest.mocked(prepareDepth).mockResolvedValueOnce(prepared);
    const toPreview = jest.spyOn(FileUtil, 'loadImageBase64').mockResolvedValue('data:image/jpeg;base64,depth');
    let releasePrevious!: () => void;
    const previous = new Promise<void>(resolve => { releasePrevious = resolve; });
    let started!: () => void;
    const inferred = new Promise<void>(resolve => { started = resolve; });
    jest.mocked(predictBrowserTask).mockImplementationOnce(async (blob, _name, onDepthInferred) => {
        expect(blob).toBe(resized);
        onDepthInferred();
        return {task: 'depth', width: 1280, height: 720, depthPreview: new Blob(['depth']),
            boxes: [], obb: [], keypoints: [], masks: new Uint8Array(), depth: new Uint8Array(),
            depth_range: [.72, 8.83], speed: {preprocess: 1, inference: 2, postprocess: 3}};
    });

    try {
        const readPrepared = prefetch ? async () => prepared : undefined;
        const finished = runBrowserTask(image, 'yolo26n-depth.onnx', undefined, readPrepared, {onInferred: started, previous});
        await inferred;
        if (prefetch) expect(prepareDepth).not.toHaveBeenCalled();
        else expect(prepareDepth).toHaveBeenCalledWith({kind: 'prepare-depth', blob: source});
        await Promise.resolve();
        expect(toPreview).not.toHaveBeenCalled();
        expect(testStore.getState().labels.imagesData[0].depthEstimate).toBeUndefined();
        releasePrevious();
        const outcome = await finished;
        expect(outcome.preview).toBe('data:image/jpeg;base64,depth');
        expect(outcome.depth).toMatchObject({modelName: 'yolo26n-depth.onnx', range: [.72, 8.83],
            sourceWidth: 1920, sourceHeight: 1080, resultWidth: 1280, resultHeight: 720,
            speed: {preprocess: 1, inference: 2, postprocess: 3},
            visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65}});
        const saved = testStore.getState().labels.imagesData[0];
        expect(saved.depthEstimate).toMatchObject({preview: outcome.preview, ...outcome.depth});
        expect(saved.labelRects).toHaveLength(0);
    } finally {
        releasePrevious();
        jest.restoreAllMocks();
    }
});

it('shows OBB polygons on the main canvas without creating a comparison preview', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'image.jpg')),
        id: 'obb-image'};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateActiveLabelViewType(LabelType.RECT));
    testStore.dispatch(updateActiveLabelType(LabelType.RECT));
    testStore.dispatch(toggleImageSegmentationLabelsVisibility(image.id));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['image']));
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    const originalCreateImageBitmap = global.createImageBitmap;
    global.createImageBitmap = jest.fn().mockResolvedValue({width: 100, height: 100, close: jest.fn()});
    jest.mocked(predictBrowserTask).mockResolvedValue({task: 'obb', obb: [{
        x: 50, y: 50, w: 40, h: 20, angle: Math.PI / 4, cls: 0,
        name: 'Plane', conf: .942, color: '#00f',
    }]} as Results);

    try {
        const outcome = await runBrowserTask(image, 'yolo26n-obb.onnx');
        const state = testStore.getState();
        expect(outcome.preview).toBeUndefined();
        expect(state.labels.activeLabelViewType).toBe(LabelType.ALL);
        expect(state.labels.activeLabelType).toBe(LabelType.ALL);
        expect(state.ai.imageAIStates.get(image.id)?.segmentationLabelsVisible).toBe(true);
        expect(state.labels.imagesData[0].labelPolygons).toHaveLength(1);
        expect(state.labels.imagesData[0].labelPolygons[0].vertices).toHaveLength(4);
        expect(state.ai.imageSegmentationResults.get(image.id)?.[0].obb)
            .toEqual({classId: 0, trackId: undefined, modelName: 'yolo26n-obb.onnx'});

        const firstPolygon = state.labels.imagesData[0].labelPolygons[0];
        testStore.dispatch(updateImageDataById(image.id, {...state.labels.imagesData[0], labelPolygons: [
            firstPolygon,
            {...firstPolygon, id: 'manual', isCreatedByAI: false},
            {...firstPolygon, id: 'other-model', extra: {obb: {modelName: 'other-obb.onnx'}}},
        ]}));
        await runBrowserTask(image, 'yolo26n-obb.onnx');
        expect(testStore.getState().labels.imagesData[0].labelPolygons.map(polygon => polygon.id))
            .toEqual(['manual', 'other-model', expect.not.stringMatching(firstPolygon.id)]);

        jest.mocked(predictBrowserTask).mockResolvedValue({task: 'obb', obb: []} as unknown as Results);
        await runBrowserTask(image, 'yolo26n-obb.onnx');
        expect(testStore.getState().labels.imagesData[0].labelPolygons.map(polygon => polygon.id))
            .toEqual(['manual', 'other-model']);
    } finally {
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});
