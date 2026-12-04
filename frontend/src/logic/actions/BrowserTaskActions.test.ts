import type {Results} from '@ultralytics/yolo';
import configureStore from '../../configureStore';
import {store} from '../../index';
import {ImageDataUtil} from '../../utils/ImageDataUtil';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {updateActiveImageIndex, updateActiveLabelViewType, updateImageData} from '../../store/labels/actionCreators';
import {toggleImageSegmentationLabelsVisibility} from '../../store/ai/actionCreators';
import {LabelType} from '../../data/enums/LabelType';
import {LabelUtil} from '../../utils/LabelUtil';
import {EditorModel} from '../../staticModels/EditorModel';
import {updateVideoMode} from '../../store/video/actionCreators';
import {predictBrowserTask} from '../../demo/BrowserObjectDetector';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';
import {obbCorners, runBrowserTask} from './BrowserTaskActions';

jest.mock('@ultralytics/yolo', () => ({annotate: jest.fn()}), {virtual: true});

jest.mock('../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));
jest.mock('../../demo/BrowserObjectDetector', () => ({
    ...jest.requireActual('../../demo/BrowserObjectDetector'), predictBrowserTask: jest.fn(),
}));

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

it('saves browser instance masks as editable polygons on a video frame, without detection rectangles', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const manualRect = LabelUtil.createLabelRect('manual', {x: 0, y: 0, width: 1, height: 1});
    const previousSegmentBox = {...LabelUtil.createLabelRect('cat', {x: 1, y: 1, width: 8, height: 9}),
        isCreatedByAI: true, annotationModel: 'yolo26n-seg.onnx'};
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['frame'], 'frame.jpg')),
        id: 'segment-frame', labelRects: [manualRect, previousSegmentBox]};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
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
    jest.mocked(predictBrowserTask).mockResolvedValue({task: 'segment', width: 12, height: 12,
        boxes: [
            {x1: 1, y1: 1, x2: 9, y2: 10, cls: 0, name: 'cat', conf: .9, color: '#ff0000'},
            {x1: 5, y1: 1, x2: 11, y2: 8, cls: 1, name: 'chair', conf: .8, color: '#00ff00'},
        ], masks} as Results);

    try {
        const outcome = await runBrowserTask(image, 'yolo26n-seg.onnx');
        const state = testStore.getState();
        const saved = state.labels.imagesData[0];
        expect(outcome.title).toBe('分割：2 个目标');
        expect(state.labels.activeLabelViewType).toBe(LabelType.POLYGON);
        expect(saved.labelRects).toEqual([manualRect]);
        expect(saved.labelPolygons).toHaveLength(2);
        expect(saved.labelPolygons[0].vertices.length).toBeGreaterThan(4);
        expect(EditorModel.playbackImageData?.labelPolygons).toHaveLength(2);
        expect(state.ai.imageSegmentationResults.get(image.id)?.every(result => !!result.mask)).toBe(true);
    } finally {
        EditorModel.playbackImageData = null;
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});

it('returns depth range, dimensions, visualization settings and timings without making labels', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'depth.jpg')),
        id: 'depth-image'};
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('test-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['image']));
    const originalCreateImageBitmap = global.createImageBitmap;
    global.createImageBitmap = jest.fn().mockResolvedValue({width: 100, height: 80, close: jest.fn()});
    jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,depth');
    jest.mocked(predictBrowserTask).mockResolvedValue({task: 'depth', width: 100, height: 80,
        depth_range: [.72, 8.83], speed: {preprocess: 1, inference: 2, postprocess: 3}} as Results);

    try {
        const outcome = await runBrowserTask(image, 'yolo26n-depth.onnx');
        expect(outcome.preview).toBe('data:image/jpeg;base64,depth');
        expect(outcome.depth).toMatchObject({modelName: 'yolo26n-depth.onnx', range: [.72, 8.83],
            sourceWidth: 100, sourceHeight: 80, resultWidth: 100, resultHeight: 80,
            speed: {preprocess: 1, inference: 2, postprocess: 3},
            visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65}});
        expect(testStore.getState().labels.imagesData[0].labelRects).toHaveLength(0);
    } finally {
        global.createImageBitmap = originalCreateImageBitmap;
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
        expect(state.ai.imageAIStates.get(image.id)?.segmentationLabelsVisible).toBe(true);
        expect(state.labels.imagesData[0].labelPolygons).toHaveLength(1);
        expect(state.labels.imagesData[0].labelPolygons[0].vertices).toHaveLength(4);
        expect(state.ai.imageSegmentationResults.get(image.id)?.[0].obb)
            .toEqual({classId: 0, trackId: undefined, modelName: 'yolo26n-obb.onnx'});
    } finally {
        global.createImageBitmap = originalCreateImageBitmap;
        jest.restoreAllMocks();
    }
});
