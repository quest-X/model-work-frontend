import type {Results} from '@ultralytics/yolo';
import configureStore from '../../configureStore';
import {store} from '../../index';
import {ImageDataUtil} from '../../utils/ImageDataUtil';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {updateActiveImageIndex, updateActiveLabelViewType, updateImageData} from '../../store/labels/actionCreators';
import {toggleImageSegmentationLabelsVisibility} from '../../store/ai/actionCreators';
import {LabelType} from '../../data/enums/LabelType';
import {predictBrowserTask} from '../../demo/BrowserObjectDetector';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';
import {obbCorners, runBrowserTask} from './BrowserTaskActions';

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
