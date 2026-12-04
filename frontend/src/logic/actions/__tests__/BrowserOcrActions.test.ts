import configureStore from '../../../configureStore';
import {store} from '../../../index';
import {recognizeBrowserText} from '../../../demo/BrowserOcr';
import {updateActiveImageIndex, updateImageData, updateLabelNames} from '../../../store/labels/actionCreators';
import {ImageDataUtil} from '../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../utils/LabelUtil';
import {updateVideoMode} from '../../../store/video/actionCreators';
import {EditorModel} from '../../../staticModels/EditorModel';
import {IndexedDBManager} from '../../../utils/IndexedDBManager';
import {EditorActions} from '../EditorActions';
import {SmartAnnotationActions} from '../SmartAnnotationActions';
import {recognizeCurrentImage} from '../BrowserOcrActions';

jest.mock('../../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));
jest.mock('../../../demo/BrowserOcr', () => ({recognizeBrowserText: jest.fn()}));

let testStore: ReturnType<typeof configureStore>;
beforeEach(() => {
    testStore = configureStore();
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('workspace');
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
});
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

it('creates editable text labels while preserving existing annotations and case', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['image'], 'text.png'));
    image.labelRects = [LabelUtil.createLabelRect(null, {x: 1, y: 2, width: 3, height: 4})];
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    const existing = LabelUtil.createLabelName('ABC');
    testStore.dispatch(updateLabelNames([existing]));
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(image.fileData);
    jest.mocked(recognizeBrowserText).mockResolvedValue([
        {text: 'ABC', bbox: [10, 20, 30, 40], confidence: .98},
        {text: 'abc', bbox: [50, 60, 80, 90], confidence: .91},
    ]);

    expect(await recognizeCurrentImage(image, new AbortController().signal)).toBe(2);
    const state = testStore.getState();
    expect(state.labels.imagesData[0].labelRects).toHaveLength(3);
    expect(state.labels.imagesData[0].labelRects[1]).toMatchObject({
        labelId: existing.id, rect: {x: 10, y: 20, width: 20, height: 20}, confidence: .98, isCreatedByAI: true,
    });
    expect(state.labels.labels.map(label => label.name)).toEqual(['ABC', 'abc']);
    expect(state.labels.imagesData[0].labelRects[2].labelId).toBe(state.labels.labels[1].id);
});

it('does not write a result after cancellation or switching workspaces', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['image'], 'text.png'));
    testStore.dispatch(updateImageData([image]));
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(image.fileData);
    const controller = new AbortController();
    jest.mocked(recognizeBrowserText).mockImplementation(async () => {
        controller.abort();
        return [{text: 'text', bbox: [1, 2, 3, 4], confidence: .9}];
    });
    await recognizeCurrentImage(image, controller.signal);
    expect(testStore.getState().labels.imagesData[0].labelRects).toHaveLength(0);

    jest.mocked(IndexedDBManager.getWorkspaceId).mockReturnValueOnce('old').mockReturnValue('new');
    await expect(recognizeCurrentImage(image, new AbortController().signal)).rejects.toThrow('工作任务已变更');
    expect(testStore.getState().labels.imagesData[0].labelRects).toHaveLength(0);
});

it('writes a paused video result to its captured frame after the user switches frames', async () => {
    const first = ImageDataUtil.createImageDataFromFileData(new File([], 'frame-0.jpg'));
    const second = ImageDataUtil.createImageDataFromFileData(new File([], 'frame-1.jpg'));
    testStore.dispatch(updateImageData([first, second]));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    const frame = new Blob(['frame'], {type: 'image/jpeg'});
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(frame);
    jest.mocked(recognizeBrowserText).mockImplementation(async () => {
        testStore.dispatch(updateActiveImageIndex(1));
        return [{text: 'frame text', bbox: [2, 3, 8, 9], confidence: .9}];
    });
    await recognizeCurrentImage(first, new AbortController().signal);
    expect(jest.mocked(recognizeBrowserText)).toHaveBeenCalledWith(frame, expect.any(AbortSignal));
    expect(testStore.getState().labels.imagesData[0].labelRects).toHaveLength(1);
    expect(testStore.getState().labels.imagesData[1].labelRects).toHaveLength(0);
    expect(EditorModel.latestImagesData[0].labelRects).toHaveLength(1);
    EditorModel.latestImagesData = null;
});
