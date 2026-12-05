import {waitFor} from '@testing-library/react';
import configureStore from '../../../configureStore';
import {store} from '../../../index';
import {ImageDataUtil} from '../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../utils/LabelUtil';
import {updateImageData, updateActiveImageIndex} from '../../../store/labels/actionCreators';
import {updateVideoMode} from '../../../store/video/actionCreators';
import {updateLanguage} from '../../../store/general/actionCreators';
import {Language} from '../../../data/LanguageConfig';
import {ActiveModel} from '../../../ai/ActiveModel';
import {Action} from '../../../store/Actions';
import {NotificationType} from '../../../data/enums/NotificationType';
import {EditorModel} from '../../../staticModels/EditorModel';
import {SegmentationAPIDetector, SegmentationResult} from '../../../ai/SegmentationAPIDetector';
import {AISegmentationActions} from '../AISegmentationActions';
import {SmartAnnotationActions} from '../SmartAnnotationActions';
import {FrameExtractorService} from '../../../services/FrameExtractorService';
import {captureBrowserVideoFrames} from '../BrowserVideoFrameCapture';

jest.mock('../../../demo/DemoMode', () => ({...jest.requireActual('../../../demo/DemoMode'), isDemoMode: false}));
jest.mock('../../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));
jest.mock('../AISegmentationActions', () => ({AISegmentationActions: {applySingleResult: jest.fn()}}));
jest.mock('../BrowserVideoFrameCapture', () => ({
    ...jest.requireActual('../BrowserVideoFrameCapture'), captureBrowserVideoFrames: jest.fn(),
}));

const promptWindow = window as Window & {__openSightPromptInferring?: boolean};
let testStore: ReturnType<typeof configureStore>;

function usePromptImage(bytes = 'image') {
    const image = ImageDataUtil.createImageDataFromFileData(new File([bytes], 'frame_0.jpg'));
    image.labelRects = [
        {...LabelUtil.createLabelRect(null, {x: 1, y: 2, width: 10, height: 20}), id: 'manual'},
        {...LabelUtil.createLabelRect(null, {x: 1, y: 2, width: 10, height: 20}), id: 'prompt', isPrompt: true},
    ];
    testStore.dispatch(updateImageData([image]));
    testStore.dispatch(updateActiveImageIndex(0));
    return image;
}

beforeEach(() => {
    jest.clearAllMocks();
    testStore = configureStore();
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    promptWindow.__openSightPromptInferring = false;
    EditorModel.videoSessionId = null;
    ActiveModel.setSegmentation('');
});

afterEach(() => {
    SmartAnnotationActions.releaseBrowserVideoCapture();
    jest.restoreAllMocks();
    delete promptWindow.__openSightPromptInferring;
    EditorModel.videoSessionId = null;
    EditorModel.videoElement = null;
});

it('releases the inference flag when a real zero-byte frame has no video session', async () => {
    usePromptImage('');
    testStore.dispatch(updateVideoMode(true));
    const predict = jest.spyOn(SegmentationAPIDetector, 'predictFromBlob');
    const pending = SmartAnnotationActions.runAllPrompts();
    expect(promptWindow.__openSightPromptInferring).toBe(true);
    await pending;
    expect(promptWindow.__openSightPromptInferring).toBe(false);
    expect(predict).not.toHaveBeenCalled();
    expect(AISegmentationActions.applySingleResult).not.toHaveBeenCalled();
    expect(testStore.getState().labels.imagesData[0].labelRects.map(rect => rect.id)).toEqual(['manual', 'prompt']);
    expect(testStore.getState().notifications.queue).toEqual([
        expect.objectContaining({type: NotificationType.ERROR, inferenceResult: expect.objectContaining({succeeded: 0, failed: 1, reason: 'Could not obtain image bytes for the active frame'})}),
    ]);
});

it('extracts the requested video frame even when another frame is active', async () => {
    const frames = [0, 1].map(index => ImageDataUtil.createImageDataFromFileData(
        new File([], `frame_${index}.jpg`)));
    testStore.dispatch(updateImageData(frames));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    EditorModel.videoSessionId = 'video-session';
    const frame = new File(['second-frame'], 'frame_000001.jpg', {type: 'image/jpeg'});
    const fetch = jest.spyOn(FrameExtractorService, 'fetchFrameRange').mockResolvedValue([frame]);

    expect(await SmartAnnotationActions.resolveImageBlob(frames[1])).toBe(frame);
    expect(fetch).toHaveBeenCalledWith('video-session', 1, 1);
});

it('uses a separate decoder for selected video frames without seeking the displayed player', async () => {
    const frames = [0, 1].map(index => ImageDataUtil.createImageDataFromFileData(
        new File([], `frame_${index}.jpg`)));
    testStore.dispatch(updateImageData(frames));
    testStore.dispatch(updateActiveImageIndex(0));
    testStore.dispatch(updateVideoMode(true));
    const player = document.createElement('video');
    player.src = 'https://example.test/dog.mp4';
    player.currentTime = 0;
    EditorModel.videoElement = player;
    jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    jest.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(2);
    const frame = new Blob(['second-frame'], {type: 'image/jpeg'});
    jest.mocked(captureBrowserVideoFrames).mockResolvedValue([frame]);

    expect(await SmartAnnotationActions.resolveImageBlob(frames[1])).toBe(frame);
    expect(captureBrowserVideoFrames).toHaveBeenCalledWith(expect.any(HTMLVideoElement), [1], 30,
        expect.any(Function), expect.any(Function), false, undefined);
    expect(jest.mocked(captureBrowserVideoFrames).mock.calls[0][0]).not.toBe(player);
    expect(player.currentTime).toBe(0);
    const onSnapshot = jest.fn();
    expect(await SmartAnnotationActions.resolveImageBlob(frames[1], true, onSnapshot)).toBe(frame);
    expect(captureBrowserVideoFrames).toHaveBeenLastCalledWith(expect.any(HTMLVideoElement), [1], 30,
        expect.any(Function), expect.any(Function), true, onSnapshot);
});

it('holds the flag during inference, preserves all progress steps and clears only prompts on success', async () => {
    const image = usePromptImage();
    let finish: (results: SegmentationResult[]) => void;
    let started: () => void;
    const requested = new Promise<void>(resolve => { started = resolve; });
    jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockImplementation(() => new Promise(resolve => {
        finish = resolve;
        started();
    }));
    const pending = SmartAnnotationActions.runAllPrompts();
    await requested;
    expect(promptWindow.__openSightPromptInferring).toBe(true);
    expect(testStore.getState().notifications.queue[0]).toMatchObject({isInferenceProgress: true, currentStep: 2});
    finish?.([]);
    await pending;
    expect(promptWindow.__openSightPromptInferring).toBe(false);
    expect(AISegmentationActions.applySingleResult).toHaveBeenCalledWith(expect.objectContaining({id: image.id,
        labelRects: [expect.objectContaining({id: 'manual'})]}), [], 'smart');
    expect(testStore.getState().notifications.queue).toEqual([
        expect.objectContaining({type: NotificationType.SUCCESS, i18nHeader: 'aiInference.completed',
            inferenceResult: expect.objectContaining({succeeded: 1, failed: 0, outputCount: 0})}),
    ]);
    const actions = jest.mocked(store.dispatch).mock.calls.map(([action]) => action);
    expect(actions.flatMap(action => action.type === Action.UPDATE_NOTIFICATION_BY_ID
        ? [action.payload.notification.currentStep] : [])).toEqual([1, 2, 3]);
    expect(actions.filter(action => action.type === Action.DELETE_NOTIFICATION_BY_ID)).toHaveLength(1);
});

it.each([
    [true, Language.CHINESE, '正在生成分割结果'],
    [true, Language.ENGLISH, 'Generating segmentation'],
    [false, Language.CHINESE, '推理中'],
    [false, Language.ENGLISH, 'Inferring'],
])('reports the actual model when available (demo=%s, %s)', async (isDemoMode, language, stepDescription) => {
    const demo = jest.requireMock<{isDemoMode: boolean}>('../../../demo/DemoMode');
    demo.isDemoMode = isDemoMode;
    try {
        usePromptImage();
        testStore.dispatch(updateLanguage(language));
        const {reportBrowserModelStage} = await import('../../../demo/BrowserModelStage');
        jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockImplementation(async () => {
            if (isDemoMode) {
                reportBrowserModelStage('download');
                reportBrowserModelStage('load');
                reportBrowserModelStage('encode');
                reportBrowserModelStage('infer');
            }
            return [];
        });

        await SmartAnnotationActions.runAllPrompts();

        const updates = jest.mocked(store.dispatch).mock.calls.flatMap(([action]) =>
            action.type === Action.UPDATE_NOTIFICATION_BY_ID ? [action.payload.notification] : []);
        expect(updates.at(-2)).toMatchObject({
            currentStep: 2, stepDescription, i18nHeader: 'aiInference.inProgress',
            inferenceModel: isDemoMode ? 'SAM ViT-B' : undefined, inferenceTask: 'segment',
        });
        if (isDemoMode) expect(updates.find(update =>
            update.stepDescription === (language === Language.CHINESE ? '正在编码图像' : 'Encoding image'),
        )).toMatchObject({currentStep: 2});
    } finally {
        demo.isDemoMode = false;
    }
});

it('releases the flag and progress notification after a thrown request while retaining retry prompts', async () => {
    usePromptImage();
    jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockRejectedValue(new Error('SAM unavailable'));
    await SmartAnnotationActions.runAllPrompts();
    expect(promptWindow.__openSightPromptInferring).toBe(false);
    expect(AISegmentationActions.applySingleResult).not.toHaveBeenCalled();
    expect(testStore.getState().labels.imagesData[0].labelRects.map(rect => rect.id)).toEqual(['manual', 'prompt']);
    expect(testStore.getState().notifications.queue).toEqual([
        expect.objectContaining({type: NotificationType.ERROR, inferenceResult: expect.objectContaining({succeeded: 0, failed: 1, reason: 'SAM unavailable'})}),
    ]);
});

it('does not clear another active inference flag when this call has no prompts to run', async () => {
    const image = usePromptImage();
    testStore.dispatch(updateImageData([{...image, labelRects: []}]));
    promptWindow.__openSightPromptInferring = true;
    await SmartAnnotationActions.runAllPrompts();
    expect(promptWindow.__openSightPromptInferring).toBe(true);
    expect(store.dispatch).not.toHaveBeenCalled();
});


it('uses the currently decoded video frame for demo SAM prompts', async () => {
    const demo = jest.requireMock<{isDemoMode: boolean}>('../../../demo/DemoMode');
    demo.isDemoMode = true;
    const oldVideo = EditorModel.videoElement;
    try {
        usePromptImage('old-frame');
        testStore.dispatch(updateVideoMode(true));
        const video = document.createElement('video');
        Object.defineProperties(video, {readyState: {value: 4}, videoWidth: {value: 40}, videoHeight: {value: 30}});
        EditorModel.videoElement = video;
        const draw = jest.fn();
        jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: draw} as unknown as CanvasRenderingContext2D);
        const current = new Blob(['current-frame'], {type: 'image/jpeg'});
        jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(current));
        const predict = jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockResolvedValue([]);
        await SmartAnnotationActions.runAllPrompts();
        expect(draw).toHaveBeenCalledWith(video, 0, 0);
        expect(predict).toHaveBeenCalledWith(current, 'frame_0.jpg', expect.anything());
    } finally {
        demo.isDemoMode = false;
        EditorModel.videoElement = oldVideo;
        jest.restoreAllMocks();
    }
});

it('does not apply a delayed SAM result to a different active image', async () => {
    const original = usePromptImage();
    const other = ImageDataUtil.createImageDataFromFileData(new File(['other'], 'other.jpg'));
    let finish: ((results: SegmentationResult[]) => void) | undefined;
    jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockImplementation(() => new Promise(resolve => {finish = resolve;}));
    const running = SmartAnnotationActions.runAllPrompts();
    await waitFor(() => expect(finish).toBeDefined());
    testStore.dispatch(updateImageData([original, other]));
    testStore.dispatch(updateActiveImageIndex(1));
    finish?.([]);
    await running;
    expect(AISegmentationActions.applySingleResult).not.toHaveBeenCalled();
    expect(testStore.getState().labels.imagesData[0].labelRects.some(rect => rect.isPrompt)).toBe(true);
});
