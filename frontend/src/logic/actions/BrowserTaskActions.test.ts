import type {Results} from '@ultralytics/yolo';
import configureStore from '../../configureStore';
import {store} from '../../index';
import {ImageDataUtil} from '../../utils/ImageDataUtil';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {updateActiveImageIndex, updateActiveLabelViewType, updateImageData} from '../../store/labels/actionCreators';
import {toggleImageSegmentationLabelsVisibility} from '../../store/ai/actionCreators';
import {LabelType} from '../../data/enums/LabelType';
import {LabelUtil} from '../../utils/LabelUtil';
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
