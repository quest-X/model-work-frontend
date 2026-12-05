import configureStore from '../../configureStore';
import {store} from '../../index';
import {ImageDataUtil} from '../../utils/ImageDataUtil';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {updateActiveImageIndex, updateImageData} from '../../store/labels/actionCreators';
import {LabelUtil} from '../../utils/LabelUtil';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';
import {recognizeBrowserText} from '../../demo/BrowserOcr';
import {recognizeCurrentImage} from './BrowserOcrActions';
import {updateVideoMode} from '../../store/video/actionCreators';
import {EditorModel} from '../../staticModels/EditorModel';

jest.mock('../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));
jest.mock('../../demo/BrowserOcr', () => ({recognizeBrowserText: jest.fn()}));

it('writes OCR labels to each selected page and replaces its previous OCR result', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const manual = LabelUtil.createLabelRect('manual', {x: 1, y: 1, width: 2, height: 2});
    const images = ['first.png', 'second.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    images[1].labelRects.push(manual);
    testStore.dispatch(updateImageData(images));
    testStore.dispatch(updateActiveImageIndex(0));
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('ocr-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockImplementation(async image => image.fileData);
    const render = jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    jest.mocked(recognizeBrowserText).mockReset()
        .mockResolvedValueOnce([{text: 'first word', confidence: .9, bbox: [2, 3, 20, 12]}])
        .mockResolvedValueOnce([{text: 'second word', confidence: .8, bbox: [4, 5, 22, 13]}])
        .mockResolvedValueOnce([{text: 'corrected', confidence: .95, bbox: [5, 6, 23, 14]}]);

    try {
        const signal = new AbortController().signal;
        expect(await recognizeCurrentImage(images[0], signal)).toBe(1);
        expect(await recognizeCurrentImage(images[1], signal)).toBe(1);
        expect(testStore.getState().labels.activeImageIndex).toBe(0);
        expect(render).toHaveBeenCalledTimes(1);
        expect(testStore.getState().labels.imagesData[1].labelRects).toHaveLength(2);
        expect(testStore.getState().labels.imagesData[1].labelRects[0]).toEqual(manual);

        expect(await recognizeCurrentImage(images[1], signal)).toBe(1);
        const saved = testStore.getState().labels.imagesData[1];
        expect(saved.labelRects).toHaveLength(2);
        expect(saved.labelRects[0]).toEqual(manual);
        expect(saved.labelRects[1]).toMatchObject({annotationModel: 'PP-OCRv5 Mobile'});
        expect(testStore.getState().labels.labels.find(label => label.id === saved.labelRects[1].labelId)?.name)
            .toBe('corrected');
        expect(testStore.getState().ai.imageAIStates.get(images[1].id)?.inferenceHistory).toHaveLength(2);
        expect(render).toHaveBeenCalledTimes(1);
    } finally {
        jest.restoreAllMocks();
    }
});

it('writes a selected video frame without replacing the displayed frame', async () => {
    const testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    const images = [0, 1].map(index => ImageDataUtil.createImageDataFromFileData(
        new File([], `frame_${index}.jpg`)));
    testStore.dispatch(updateImageData(images));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    EditorModel.playbackImageData = images[0];
    jest.spyOn(IndexedDBManager, 'getWorkspaceId').mockReturnValue('ocr-workspace');
    jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(new Blob(['frame']));
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    jest.mocked(recognizeBrowserText).mockResolvedValue([
        {text: 'second frame', confidence: .9, bbox: [2, 3, 20, 12]},
    ]);

    try {
        expect(await recognizeCurrentImage(images[1], new AbortController().signal)).toBe(1);
        expect(testStore.getState().labels.imagesData[0].labelRects).toHaveLength(0);
        expect(testStore.getState().labels.imagesData[1].labelRects).toHaveLength(1);
        expect(EditorModel.playbackImageData?.id).toBe(images[0].id);
        expect(EditorActions.fullRender).not.toHaveBeenCalled();
    } finally {
        EditorModel.playbackImageData = null;
        EditorModel.latestImagesData = null;
        jest.restoreAllMocks();
    }
});
