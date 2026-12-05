import React from 'react';
import {Provider} from 'react-redux';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../testUtils/storeStub';
import EditorTopNavigationBar from '../EditorTopNavigationBar';
import {getBrowserDetector} from '../../../../demo/BrowserObjectDetector';
import {CallModelPopup} from '../../../PopupView/CallModelPopup/CallModelPopup';
import {recognizeCurrentImage} from '../../../../logic/actions/BrowserOcrActions';
import {prepareDepthImage, runBrowserTask} from '../../../../logic/actions/BrowserTaskActions';
import {AIDetectionActions} from '../../../../logic/actions/AIDetectionActions';
import {SmartAnnotationActions} from '../../../../logic/actions/SmartAnnotationActions';
import {EditorModel} from '../../../../staticModels/EditorModel';
import {DetectionAPIDetector} from '../../../../ai/DetectionAPIDetector';
import {SegmentationAPIDetector} from '../../../../ai/SegmentationAPIDetector';
import {deleteNotificationById} from '../../../../store/notifications/actionCreators';
import {setActiveQueueItem} from '../../../../store/queue/actionCreators';
import {reportBrowserModelStage} from '../../../../demo/BrowserModelStage';
import {BROWSER_OCR_MODEL, DEMO_MODEL_SELECTED} from '../../../../demo/DemoInferenceCatalog';
import {BROWSER_SAM_MODEL} from '../../../../demo/BrowserSam';
import {selectAllImages, updateActiveImageIndex, updateImageData} from '../../../../store/labels/actionCreators';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {Language} from '../../../../data/LanguageConfig';
import {LabelType} from '../../../../data/enums/LabelType';
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {updateActiveDemoModelName, updateEraserMode, updateLanguage, updateSmartAnnotationActiveStatus} from '../../../../store/general/actionCreators';
import {updateVideoMode} from '../../../../store/video/actionCreators';
import {toggleImageAILabelsVisibility, updateFullImageInferenceStatus} from '../../../../store/ai/actionCreators';
import * as VideoTimelineModule from '../../VideoTimeline/VideoTimeline';

jest.mock('../../../../logic/actions/BrowserOcrActions', () => ({recognizeCurrentImage: jest.fn().mockResolvedValue(1)}));
jest.mock('../../../../logic/actions/BrowserTaskActions', () => ({runBrowserTask: jest.fn(), prepareDepthImage: jest.fn()}));
jest.mock('../../../../demo/BrowserModelStage', () => ({
    ...jest.requireActual('../../../../demo/BrowserModelStage'), yieldToBrowser: async () => undefined,
}));

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));

beforeEach(() => {
    store.dispatch(updateLanguage(Language.CHINESE));
    store.dispatch(updateActiveDemoModelName('yolo26n.onnx'));
    global.fetch = jest.fn().mockImplementation(async (input: string) => ({
        json: async () => input.endsWith('/health')
            ? {model: 'yolo26n.onnx', loaded_models: ['yolo26n.onnx'], model_tasks: {'yolo26n.onnx': 'detect'}}
            : {models: []},
    }));
});

it('shows a counted result when the selected engine model cannot be loaded', async () => {
    const demoMode = jest.requireMock('../../../../demo/DemoMode') as {isDemoMode: boolean};
    demoMode.isDemoMode = false;
    const detect = jest.spyOn(AIDetectionActions, 'detectBatch').mockResolvedValue();
    store.dispatch(updateVideoMode(false));
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'image.jpg'));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(fetch).mockImplementation(async input => {
        const url = String(input);
        return {
            ok: !url.endsWith('/switch-model'),
            status: url.endsWith('/switch-model') ? 404 : 200,
            json: async () => url.endsWith('/health')
                ? {model: 'custom.pt', loaded_models: ['custom.pt'], model_tasks: {'custom.pt': 'detect'}}
                : {models: [{name: 'yolo26n', type: 'detection'}]},
        } as Response;
    });
    try {
        const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
        const menu = container.querySelector('[data-action="select-inference-model"]');
        await waitFor(() => expect(menu).toHaveAttribute('title', expect.stringContaining('custom.pt')));
        fireEvent.click(menu);
        fireEvent.click(screen.getAllByRole('checkbox', {name: /custom\.pt/})[0]);
        fireEvent.click(screen.getAllByRole('checkbox', {name: /yolo26n/})[0]);
        await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));});
        expect(detect).not.toHaveBeenCalled();
        expect(store.getState().notifications.queue.at(-1)).toMatchObject({
            i18nHeader: 'aiInference.failed', inferenceModel: 'yolo26n', inferenceUnit: 'image',
            inferenceResult: {succeeded: 0, failed: 1, reason: '模型加载失败'},
        });
    } finally {
        demoMode.isDemoMode = true;
        detect.mockRestore();
    }
});

it.each([
    {language: Language.CHINESE, labels: [
        ['zoom-in', '放大'], ['zoom-out', '缩小'], ['zoom-max', '原尺寸大小'],
        ['zoom-fit', '自适应画布'], ['cross-hair', '关闭十字线辅助'],
        ['smart-annotation', '绘制点'], ['tool-rect', '绘制矩形框'],
        ['tool-polygon', '绘制多边形'], ['eraser', '橡皮擦（单击整体擦除，拖动局部擦除）'],
    ]},
    {language: Language.ENGLISH, labels: [
        ['zoom-in', 'zoom in'], ['zoom-out', 'zoom out'], ['zoom-max', 'Original Size'],
        ['zoom-fit', 'Fit to Canvas'], ['cross-hair', 'Hide crosshair guide'],
        ['smart-annotation', 'Point-prompt segmentation (selects Meta/SAM ViT-B)'],
        ['tool-rect', 'Draw rectangles'], ['tool-polygon', 'Draw polygons'],
        ['eraser', 'Eraser (click to erase a shape, drag to erase vertices)'],
    ]},
])('shows toolbar descriptions in $language', async ({language, labels}) => {
    store.dispatch(updateLanguage(language));
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'empty.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title'));
    fireEvent.click(screen.getByRole('button', {name: language === Language.CHINESE ? '更多工具' : 'More tools'}));
    for (const [icon, expected] of labels) {
        const image = screen.getByAltText(icon);
        expect(image.parentElement?.parentElement).toHaveAttribute('aria-label', expected);
    }
    expect(screen.queryByAltText('toggle-ai-labels')).not.toBeInTheDocument();
});

it('shows the visibility control only on frames with labels', async () => {
    const empty = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'empty.png'));
    const labeled = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'labeled.png'));
    labeled.labelRects.push({
        id: 'rect-1', labelId: null, isVisible: true,
        rect: {x: 0, y: 0, width: 10, height: 10},
        isCreatedByAI: false, status: LabelStatus.ACCEPTED, suggestedLabel: '',
    });
    store.dispatch(updateImageData([empty, labeled]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title'));
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    expect(screen.queryByAltText('toggle-ai-labels')).not.toBeInTheDocument();
    act(() => { store.dispatch(updateActiveImageIndex(1)); });
    expect(screen.getByAltText('toggle-ai-labels')).toBeInTheDocument();
    act(() => { store.dispatch(updateActiveImageIndex(0)); });
    expect(screen.queryByAltText('toggle-ai-labels')).not.toBeInTheDocument();
});

it('restores a hidden detection family from mixed visibility while keeping SAM prompts visible', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'mixed.png'));
    image.labelRects.push(
        {id: 'detection', labelId: null, isVisible: true,
            rect: {x: 0, y: 0, width: 10, height: 10}, isCreatedByAI: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: null},
        {id: 'sam-prompt', labelId: null, isVisible: true,
            rect: {x: 20, y: 20, width: 10, height: 10}, isCreatedByAI: false,
            status: LabelStatus.ACCEPTED, suggestedLabel: null,
            isPrompt: true, promptLabel: 'positive'},
    );
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    store.dispatch(toggleImageAILabelsVisibility(image.id));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title'));
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    const button = screen.getByAltText('toggle-ai-labels');
    expect(button.parentElement?.parentElement).toHaveAttribute('aria-label', '显示标签');

    fireEvent.click(button);
    expect(store.getState().ai.imageAIStates.get(image.id)).toMatchObject({
        aiLabelsVisible: true, segmentationLabelsVisible: true,
    });
    expect(button.parentElement?.parentElement).toHaveAttribute('aria-label', '隐藏标签');
});

it.each([
    [Language.CHINESE, '隐藏标签', '显示标签'],
    [Language.ENGLISH, 'Hide labels', 'Show labels'],
])('updates the label visibility description in %s', async (language, visibleText, hiddenText) => {
    store.dispatch(updateLanguage(language));
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'labeled.png'));
    image.labelRects.push({
        id: 'rect-1', labelId: null, isVisible: true,
        rect: {x: 0, y: 0, width: 10, height: 10},
        isCreatedByAI: false, status: LabelStatus.ACCEPTED, suggestedLabel: '',
    });
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title'));
    fireEvent.click(screen.getByRole('button', {name: language === Language.CHINESE ? '更多工具' : 'More tools'}));
    const button = screen.getByAltText('toggle-ai-labels');
    expect(button.parentElement?.parentElement).toHaveAttribute('aria-label', visibleText);
    fireEvent.click(button);
    expect(button.parentElement?.parentElement).toHaveAttribute('aria-label', hiddenText);
});

it('keeps one eraser button available and toggles it off on the second click', async () => {
    store.dispatch(updateSmartAnnotationActiveStatus(false));
    store.dispatch(updateEraserMode(false));
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'empty.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    const eraser = screen.getByAltText('eraser');
    expect(eraser).toHaveAttribute('src', 'ico/eraser.png');
    expect(screen.queryByAltText('eraser-fine')).not.toBeInTheDocument();
    expect(eraser.parentElement).not.toHaveClass('active');

    fireEvent.click(eraser);
    expect(store.getState().general.eraserMode).toBe(true);
    expect(eraser.parentElement).toHaveClass('active');
    fireEvent.click(eraser);
    expect(store.getState().general.eraserMode).toBe(false);
    expect(eraser.parentElement).not.toHaveClass('active');
});

it.each([
    {negative: false, restoredTool: false},
    {negative: false, restoredTool: true},
])('selects the built-in SAM from the point tool (negative=$negative, restored=$restoredTool)', async ({
    negative, restoredTool,
}) => {
    store.dispatch(updateSmartAnnotationActiveStatus(restoredTool));
    store.dispatch(updateEraserMode(true));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const toolbarModel = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    const pointTool = screen.getByAltText('smart-annotation');

    jest.useFakeTimers();
    try {
        fireEvent.click(pointTool);
        act(() => { jest.advanceTimersByTime(200); });
        expect(toolbarModel).toHaveAttribute('title', 'SAM ViT-B(实例分割)');
        expect(store.getState().general).toMatchObject({
            activePopupType: null, smartAnnotationActive: true, eraserMode: false, samNegativeMode: negative,
        });
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.POINT);
        expect(jest.mocked(fetch).mock.calls.every(([input]) => !String(input).endsWith('/switch-model'))).toBe(true);

        fireEvent.click(pointTool);
        act(() => { jest.advanceTimersByTime(200); });
        expect(store.getState().general).toMatchObject({
            activePopupType: null, smartAnnotationActive: false, samNegativeMode: false,
        });
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.ALL);
    } finally {
        jest.useRealTimers();
    }
});

it('offers selected and built-in model groups and switches YOLO and SAM', async () => {
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(screen.getByTitle('yolo26n(目标检测)'));
    expect(screen.getByText(/已选模型/)).toBeInTheDocument();
    expect(screen.getByText(/内置模型/)).toBeInTheDocument();
    expect(screen.getByText('Ultralytics')).toBeInTheDocument();
    expect(screen.getByText('Meta')).toBeInTheDocument();
    expect(screen.getByText('Baidu')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})).toHaveLength(2);
    for (const [name, size] of [
        ['yolo26n(目标检测)', '9.9 MB'],
        ['yolo26n-seg(实例分割)', '11.2 MB'],
        ['yolo26n-depth(深度估计)', '20.8 MB'],
        ['yolo26n-pose(姿态估计)', '12.1 MB'],
        ['yolo26n-obb(旋转框检测)', '10.2 MB'],
        ['SAM ViT-B(实例分割)', '105.5 MB'],
        ['PP-OCRv5 Mobile(字符识别)', '21.5 MB'],
    ]) {
        const rows = screen.getAllByRole('checkbox', {name});
        expect(rows[rows.length - 1].closest('.InferenceMenuRow')?.querySelector('.InferenceMenuModelSize'))
            .toHaveTextContent(size);
    }
    expect(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]
        .closest('.InferenceMenuRow')?.querySelector('.InferenceMenuModelSize')).toHaveTextContent('9.9 MB');
    expect(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'})).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'yolo26n-cls(图像分类)'})).not.toBeInTheDocument();
    expect(screen.queryByText(/yolo26n-sem/)).not.toBeInTheDocument();
    expect(screen.queryByText(/外部模型/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-pose(姿态估计)'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'SAM ViT-B(实例分割)'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(字符识别)'}));
    expect(screen.getByText(/已选模型 \(4\)/)).toBeInTheDocument();
    expect(getBrowserDetector()).toBe('yolo26n.onnx');

});

it('fits the model menu above or below the selector as viewport height changes', async () => {
    const originalHeight = window.innerHeight;
    const {container} = render(<Provider store={store}><EditorTopNavigationBar/></Provider>);
    const anchor = container.querySelector('[data-action="select-inference-model"]')?.parentElement as HTMLElement;
    await waitFor(() => expect(anchor).toHaveAttribute('style'));
    fireEvent.click(anchor.querySelector('button'));
    const menu = anchor.querySelector('.InferenceModelMenu') as HTMLElement;
    anchor.getBoundingClientRect = jest.fn().mockReturnValue({left: 100, top: 370, bottom: 400});
    Object.defineProperty(menu, 'scrollHeight', {configurable: true, value: 600});
    try {
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 500});
        fireEvent.resize(window);
        expect(menu.style.bottom).toBe('calc(100% + 2px)');
        expect(menu.style.maxHeight).toBe('360px');

        Object.defineProperty(window, 'innerHeight', {configurable: true, value: 1100});
        fireEvent.resize(window);
        expect(menu.style.top).toBe('calc(100% + 2px)');
        expect(menu.style.maxHeight).toBe('690px');
    } finally {
        Object.defineProperty(window, 'innerHeight', {configurable: true, value: originalHeight});
    }
});

it('keeps checked models when the point tool selects SAM', async () => {
    store.dispatch(updateSmartAnnotationActiveStatus(false));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(字符识别)'}));
    expect(screen.getByText('已选模型 (2)')).toBeInTheDocument();
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    fireEvent.click(screen.getByAltText('smart-annotation'));
    await waitFor(() => expect(model).toHaveTextContent('SAM +2'));
    expect(model?.getAttribute('title')).toContain('SAM ViT-B(实例分割)');
    fireEvent.click(model);
    expect(screen.getByText('已选模型 (3)')).toBeInTheDocument();
});

it('selects the same browser models from the inference system popup', async () => {
    const updatePopup = jest.fn();
    const {container} = render(<Provider store={store}>
        <EditorTopNavigationBar/>
        <CallModelPopup updateActivePopupType={updatePopup} language={Language.CHINESE}
            aiModels={[]} activeAIModelId={null}/>
    </Provider>);
    const toolbarModel = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)'));
    expect(screen.getAllByRole('heading', {level: 2}).map(heading => heading.textContent)).toEqual([
        'Ultralytics', 'Meta', 'Baidu', 'ONNX Model Zoo',
    ]);
    expect(screen.getByRole('radio', {name: 'PP-OCRv5 Mobile(字符识别)'})).toBeInTheDocument();
    expect(screen.getByRole('radio', {name: 'MNIST-12(手写数字分类)'})).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(8);
    expect(screen.queryByRole('radio', {name: 'yolo26n-cls(图像分类)'})).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', {name: 'SAM ViT-B(实例分割)'}));
    fireEvent.click(screen.getByText('进入'));
    expect(toolbarModel).toHaveAttribute('title', 'SAM ViT-B(实例分割)');
    expect(store.getState().general.smartAnnotationActive).toBe(true);

    fireEvent.click(screen.getByRole('radio', {name: 'yolo26n(目标检测)'}));
    fireEvent.click(screen.getByText('进入'));
    expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)');
    expect(getBrowserDetector()).toBe('yolo26n.onnx');
    expect(store.getState().general.smartAnnotationActive).toBe(false);
    expect(updatePopup).not.toHaveBeenCalled();
    expect(jest.mocked(fetch).mock.calls.every(([input]) => !String(input).includes('/load-model'))).toBe(true);
});

it.each([
    [Language.CHINESE, '已选 2 个模型'],
    [Language.ENGLISH, '2 models selected'],
])('shows every selected model in the toolbar title for %s', async (language, label) => {
    store.dispatch(updateLanguage(language));
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'image.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const button = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(button?.getAttribute('title')).toMatch(/^yolo26n\(/));
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('checkbox', {name: /^yolo26n-depth\(/}));
    expect(button).toHaveTextContent(label);
    expect(button?.getAttribute('title')).toContain('yolo26n(');
    expect(button?.getAttribute('title')).toContain('yolo26n-depth(');
});

it('shows the same display name while object detection is running', async () => {
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'image.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    let complete!: () => void;
    const detect = jest.spyOn(AIDetectionActions, 'detectBatch').mockImplementation(async () => {
        await new Promise<void>(resolve => { complete = resolve; });
        store.dispatch(updateFullImageInferenceStatus(false));
    });
    try {
        const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
        const model = container.querySelector('[data-action="select-inference-model"]');
        await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
        fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));
        await waitFor(() => expect(detect).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('button', {name: '停止'})).toBeInTheDocument();
        expect(model).toHaveAttribute('title', 'yolo26n(目标检测)');
        expect(model).toHaveTextContent(/^yolo26n\(目标检测\)\s*▼$/);
    } finally {
        await act(async () => { complete?.(); });
        detect.mockRestore();
    }
});

it('runs the selected OCR model on the current media through the inference button', async () => {
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'text.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const toolbarModel = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(toolbarModel);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(字符识别)'}));
    expect(toolbarModel).toHaveAttribute('title', 'PP-OCRv5 Mobile(字符识别)');
    expect(screen.getByText(/已选模型 \(1\)/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', {name: '推理 x1'})); });
    expect(recognizeCurrentImage).toHaveBeenCalledWith(expect.objectContaining({fileData: expect.any(File)}),
        expect.any(AbortSignal));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.completed',
        inferenceModel: 'PP-OCRv5 Mobile',
        inferenceResult: {succeeded: 1, failed: 0, outputCount: 1},
    });
    expect(store.getState().general.activePopupType).toBeNull();
    expect(jest.mocked(fetch).mock.calls.every(([input]) => !String(input).includes('/switch-model'))).toBe(true);
});

it('keeps the selected browser SAM model when the toolbar remounts on the same image', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'cat.webp'));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    const renderToolbar = () => render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const first = renderToolbar();
    act(() => {window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: BROWSER_SAM_MODEL}));});
    expect(first.container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'SAM ViT-B(实例分割)');
    first.unmount();

    const second = renderToolbar();
    await waitFor(() => expect(second.container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'SAM ViT-B(实例分割)'));
    expect(store.getState().labels.imagesData[0].id).toBe(image.id);
    expect(store.getState().general.smartAnnotationActive).toBe(true);
});

it('runs the recommended OCR model as one batch with progress and a failure count', async () => {
    const images = ['one.png', 'two.png', 'three.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images.map(image => ({...image, isSelected: true}))));
    store.dispatch(updateActiveImageIndex(0));
    let finishSecond!: (count: number) => void;
    jest.mocked(recognizeCurrentImage).mockReset()
        .mockResolvedValueOnce(2)
        .mockImplementationOnce(() => new Promise(resolve => {finishSecond = resolve;}))
        .mockRejectedValueOnce(new Error('OCR page failed'));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'yolo26n(目标检测)'));
    act(() => {window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: BROWSER_OCR_MODEL}));});
    expect(container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'PP-OCRv5 Mobile(字符识别)');
    fireEvent.click(screen.getByRole('button', {name: '推理 x3'}));
    await waitFor(() => expect(recognizeCurrentImage).toHaveBeenCalledTimes(2));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        inferenceTask: 'ocr', processedUnits: 1, totalUnits: 3,
    });
    act(() => reportBrowserModelStage('infer'));
    expect(store.getState().notifications.queue[0]).toMatchObject({currentStep: 2});
    await act(async () => finishSecond(1));
    expect(jest.mocked(recognizeCurrentImage).mock.calls.map(([image]) => image.id))
        .toEqual(images.map(image => image.id));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.partial',
        inferenceModel: 'PP-OCRv5 Mobile',
        inferenceResult: {succeeded: 2, failed: 1, outputCount: 3, reason: 'OCR page failed'},
    });
    expect(container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'PP-OCRv5 Mobile(字符识别)');
});

it('stops OCR after the current page when a batch is cancelled', async () => {
    const images = ['one.png', 'two.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images.map(image => ({...image, isSelected: true}))));
    store.dispatch(updateActiveImageIndex(0));
    let finishFirst!: (count: number) => void;
    jest.mocked(recognizeCurrentImage).mockReset()
        .mockImplementationOnce(() => new Promise(resolve => {finishFirst = resolve;}));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]'))
        .toHaveAttribute('title', 'yolo26n(目标检测)'));
    act(() => {window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: BROWSER_OCR_MODEL}));});
    fireEvent.click(screen.getByRole('button', {name: '推理 x2'}));
    await waitFor(() => expect(recognizeCurrentImage).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', {name: '停止'}));
    await act(async () => finishFirst(0));
    expect(recognizeCurrentImage).toHaveBeenCalledTimes(1);
    expect(store.getState().notifications.queue[0]).toMatchObject({i18nHeader: 'aiInference.cancelled'});
});

it('runs OCR on the current image until the user selects all images', async () => {
    const images = ['one.png', 'two.png', 'three.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images.map((image, index) => ({...image, isSelected: index < 2}))));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(recognizeCurrentImage).mockClear();
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(字符识别)'}));

    expect(screen.getByRole('button', {name: '推理 x1'})).toBeInTheDocument();
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));});
    expect(jest.mocked(recognizeCurrentImage).mock.calls.map(([image]) => image.id))
        .toEqual([images[0].id]);

    act(() => {store.dispatch(selectAllImages(true));});
    expect(screen.getByRole('button', {name: '推理 x3'})).toBeInTheDocument();
    jest.mocked(recognizeCurrentImage).mockClear();
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x3'}));});
    expect(jest.mocked(recognizeCurrentImage).mock.calls.map(([image]) => image.id))
        .toEqual(images.map(image => image.id));
});

it('ignores a previous video range when one image is selected for OCR', async () => {
    const context = {clearRect: jest.fn(), fillRect: jest.fn(), drawImage: jest.fn(),
        beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn(),
        closePath: jest.fn(), fill: jest.fn(), fillText: jest.fn(), setLineDash: jest.fn()};
    const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const images = ['one.png', 'two.png', 'three.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateVideoMode(false));
    store.dispatch(updateImageData(images.map((image, index) => ({...image, isSelected: index === 1}))));
    store.dispatch(updateActiveImageIndex(1));
    jest.mocked(recognizeCurrentImage).mockClear();
    try {
        const timeline = render(<VideoTimelineModule.VideoTimeline duration={6} currentTime={0}
            frames={182} currentFrame={0} fps={30} onFrameChange={jest.fn()} language={Language.CHINESE}/>);
        act(() => {window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {
            detail: {startIndex: 0, endIndex: 181},
        }));});
        expect(VideoTimelineModule.getTimelineRange()).toEqual({startFrame: 0, endFrame: 181});
        act(() => {store.dispatch(updateImageData(images.map((image, index) =>
            ({...image, isSelected: index === 1}))));});
        const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
        await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]'))
            .toHaveAttribute('title', 'yolo26n(目标检测)'));
        act(() => {window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: BROWSER_OCR_MODEL}));});
        expect(screen.getByRole('button', {name: '推理 x1'})).toBeInTheDocument();
        await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));});
        expect(jest.mocked(recognizeCurrentImage).mock.calls.map(([image]) => image.id)).toEqual([images[1].id]);
        timeline.unmount();
    } finally {
        canvas.mockRestore();
    }
});

it('prefetches the next video frame and gives the current input preparation priority', async () => {
    const images = ['frame-0.jpg', 'frame-1.jpg', 'frame-2.jpg'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateVideoMode(true));
    store.dispatch(updateImageData(images.map((image, index) => ({...image, isSelected: index < 2}))));
    store.dispatch(updateActiveImageIndex(0));
    let now = 10000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const firstBlob = new Blob(['frame-0']);
    const prepared = {blob: firstBlob, scaleX: 1, scaleY: 1, sourceWidth: 640, sourceHeight: 480};
    let finishPreparing!: (image: typeof prepared) => void;
    const preparationGate = new Promise<typeof prepared>(resolve => { finishPreparing = resolve; });
    jest.mocked(prepareDepthImage).mockClear().mockReturnValueOnce(preparationGate);
    let markSnapshot!: () => void;
    let finishEncoding!: (blob: Blob) => void;
    const jpegGate = new Promise<Blob>(resolve => { finishEncoding = resolve; });
    let allowRendered!: () => void;
    const renderGate = new Promise<void>(resolve => { allowRendered = resolve; });
    const startNextEncoding = jest.fn();
    const capture = jest.spyOn(SmartAnnotationActions, 'resolveImageBlob')
        .mockImplementationOnce((_frame, _encodeInWorker, onSnapshot) => {
            markSnapshot = onSnapshot;
            return jpegGate;
        })
        .mockImplementationOnce(async (_frame, _encodeInWorker, onSnapshot) => {
            await onSnapshot();
            startNextEncoding();
            throw new Error('帧解码失败');
        });
    jest.mocked(runBrowserTask).mockReset()
        .mockImplementationOnce(async (_image, _model, _isCancelled, readPreparedDepth, pipeline) => {
            expect(await readPreparedDepth()).toBe(prepared);
            expect(prepareDepthImage).toHaveBeenCalledWith(firstBlob);
            expect(capture.mock.calls.map(([frame]) => frame.id)).toEqual([images[0].id, images[1].id]);
            now += 450;
            pipeline.onInferred();
            await renderGate;
            return {title: '深度估计', detail: '', outputCount: 1};
        })
        .mockImplementationOnce(async (_image, _model, _isCancelled, readSource) => {
            now += 800;
            await readSource();
            throw new Error('Expected prefetched frame failure');
        });
    const context = {clearRect: jest.fn(), fillRect: jest.fn(), drawImage: jest.fn(),
        beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn(),
        closePath: jest.fn(), fill: jest.fn(), fillText: jest.fn(), setLineDash: jest.fn()};
    const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    try {
        const {container} = render(<Provider store={store}>
            <EditorTopNavigationBar />
            <VideoTimelineModule.VideoTimeline duration={3} currentTime={0}
                frames={3} currentFrame={0} fps={1} onFrameChange={jest.fn()} language={Language.CHINESE}/>
        </Provider>);
        const model = container.querySelector('[data-action="select-inference-model"]');
        await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
        fireEvent.click(model);
        fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
        fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));
        expect(screen.getByRole('button', {name: '推理 x1'})).toBeInTheDocument();
        act(() => {window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {
            detail: {startIndex: 0, endIndex: 1},
        }));});
        expect(screen.getByRole('button', {name: '推理 x2'})).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', {name: '推理 x2'}));
        await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
        await act(async () => markSnapshot());
        expect(capture).toHaveBeenCalledTimes(2);
        expect(prepareDepthImage).not.toHaveBeenCalled();
        expect(startNextEncoding).not.toHaveBeenCalled();
        await act(async () => finishEncoding(firstBlob));
        expect(prepareDepthImage).toHaveBeenCalledWith(firstBlob);
        expect(startNextEncoding).not.toHaveBeenCalled();
        await act(async () => finishPreparing(prepared));
        expect(startNextEncoding).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(runBrowserTask).toHaveBeenCalledTimes(2));
        expect(jest.mocked(runBrowserTask).mock.calls[1][4].previous).toBeInstanceOf(Promise);
        expect(screen.getByRole('button', {name: '停止'})).toBeInTheDocument();
        await act(async () => allowRendered());
        expect(jest.mocked(runBrowserTask).mock.calls.map(([image]) => image.id))
            .toEqual([images[0].id, images[1].id]);
        expect(store.getState().notifications.queue[0]).toMatchObject({
            i18nHeader: 'aiInference.partial',
            inferenceModel: 'yolo26n-depth',
            inferenceTask: 'depth',
            inferenceUnit: 'frame',
            inferenceResult: {succeeded: 1, failed: 1, outputCount: 1, elapsedMs: 1250, reason: '帧解码失败'},
        });
        fireEvent.keyDown(window, {key: 'Escape'});
        expect(screen.getByRole('button', {name: '推理 x1'})).toBeInTheDocument();
    } finally {
        markSnapshot?.();
        finishEncoding(firstBlob);
        finishPreparing(prepared);
        allowRendered();
        capture.mockRestore();
        clock.mockRestore();
        canvas.mockRestore();
        store.dispatch(updateVideoMode(false));
    }
});

it('limits video depth capture to three frames ahead of a stalled model', async () => {
    const frames = Array.from({length: 6}, (_, index) =>
        ImageDataUtil.createImageDataFromFileData(new File(['frame'], `frame-${index}.jpg`)));
    const priorVideo = EditorModel.videoElement;
    EditorModel.videoElement = Object.defineProperties(document.createElement('video'), {
        videoWidth: {value: 1920}, videoHeight: {value: 1080},
    });
    store.dispatch(updateVideoMode(true));
    store.dispatch(updateImageData(frames));
    store.dispatch(updateActiveImageIndex(0));
    const blob = new Blob(['frame']);
    jest.mocked(prepareDepthImage).mockResolvedValue({blob, sourceWidth: 1920, sourceHeight: 1080, scaleX: 1, scaleY: 1});
    const capture = jest.spyOn(SmartAnnotationActions, 'resolveImageBlob')
        .mockImplementation(async (_image, _inWorker, onSnapshot) => {
            await onSnapshot?.();
            return blob;
        });
    let releaseInference!: () => void;
    const inferenceGate = new Promise<void>(resolve => { releaseInference = resolve; });
    jest.mocked(runBrowserTask).mockReset().mockImplementation(async (_image, _model, _cancelled, read, pipeline) => {
        await read();
        await inferenceGate;
        pipeline.onInferred();
        return {title: '深度估计', detail: '', outputCount: 1};
    });
    try {
        const {container} = render(<Provider store={store}>
            <EditorTopNavigationBar />
            <VideoTimelineModule.VideoTimeline duration={6} currentTime={0}
                frames={6} currentFrame={0} fps={1} onFrameChange={jest.fn()} language={Language.CHINESE}/>
        </Provider>);
        const model = container.querySelector('[data-action="select-inference-model"]');
        await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
        fireEvent.click(model);
        fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
        fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));
        act(() => {window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {
            detail: {startIndex: 0, endIndex: 5},
        }));});
        fireEvent.click(screen.getByRole('button', {name: '推理 x6'}));
        await waitFor(() => expect(capture).toHaveBeenCalledTimes(4));
        expect(capture.mock.calls.map(([frame]) => frame.id)).toEqual(frames.slice(0, 4).map(frame => frame.id));
        fireEvent.click(screen.getByRole('button', {name: '停止'}));
        await act(async () => releaseInference());
        expect(capture).toHaveBeenCalledTimes(4);
    } finally {
        releaseInference();
        capture.mockRestore();
        jest.mocked(runBrowserTask).mockReset();
        jest.mocked(prepareDepthImage).mockReset();
        EditorModel.videoElement = priorVideo;
        store.dispatch(updateVideoMode(false));
    }
});

it('runs a browser task model on all images after select all', async () => {
    const images = ['one.png', 'two.png', 'three.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images));
    store.dispatch(selectAllImages(true));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(runBrowserTask).mockClear().mockResolvedValue({title: 'ok', detail: 'ok'});
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));

    expect(screen.getByRole('button', {name: '推理 x3'})).toBeInTheDocument();
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x3'}));});
    expect(jest.mocked(runBrowserTask).mock.calls).toEqual([
        [expect.objectContaining({id: images[0].id}), 'yolo26n-depth.onnx', expect.any(Function)],
        [expect.objectContaining({id: images[1].id}), 'yolo26n-depth.onnx', expect.any(Function)],
        [expect.objectContaining({id: images[2].id}), 'yolo26n-depth.onnx', expect.any(Function)],
    ]);
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.completed',
        inferenceModel: 'yolo26n-depth',
        inferenceResult: {succeeded: 3, failed: 0},
    });
});

it('continues a browser task batch after one page fails and reports the partial result', async () => {
    const images = ['one.png', 'two.png', 'three.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images.map(image => ({...image, isSelected: true}))));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(runBrowserTask).mockReset()
        .mockResolvedValueOnce({title: 'ok', detail: 'ok'})
        .mockRejectedValueOnce(new Error('page failed'))
        .mockResolvedValueOnce({title: 'ok', detail: 'ok'});
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-pose(姿态估计)'}));
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x3'}));});
    expect(jest.mocked(runBrowserTask).mock.calls.map(([image]) => image.id))
        .toEqual(images.map(image => image.id));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.partial',
        inferenceModel: 'yolo26n-pose',
        inferenceResult: {succeeded: 2, failed: 1, reason: 'page failed'},
    });
});

it('keeps Stop clickable during browser inference and cancels remaining images', async () => {
    const images = ['one.png', 'two.png'].map(name =>
        ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)));
    store.dispatch(updateImageData(images.map(image => ({...image, isSelected: true}))));
    store.dispatch(updateActiveImageIndex(0));
    let complete!: (outcome: {title: string; detail: string}) => void;
    jest.mocked(runBrowserTask).mockReset()
        .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-pose(姿态估计)'}));
    fireEvent.click(screen.getByRole('button', {name: '推理 x2'}));
    await waitFor(() => expect(runBrowserTask).toHaveBeenCalledTimes(1));
    const stop = screen.getByRole('button', {name: '停止'});
    expect(stop).toBeEnabled();
    fireEvent.click(stop);
    await act(async () => complete({title: 'ok', detail: 'ok'}));

    expect(runBrowserTask).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', {name: '推理 x2'})).toBeInTheDocument();
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.cancelled', inferenceModel: 'yolo26n-pose',
    });
});

it('keeps a browser plan running when browsing images and cancels it on a dataset switch', async () => {
    const originalQueue = store.getState().queue.activeQueueItemId;
    const images = ['one.png', 'two.png', 'three.png'].map(name => ({
        ...ImageDataUtil.createImageDataFromFileData(new File(['pixels'], name)), isSelected: true,
    }));
    store.dispatch(updateImageData(images));
    store.dispatch(updateActiveImageIndex(0));
    const outcome = {title: 'ok', detail: 'ok'};
    let completeFirst: (value: typeof outcome) => void;
    let completeSecond: (value: typeof outcome) => void;
    const runTask = jest.mocked(runBrowserTask).mockReset()
        .mockImplementationOnce(() => new Promise(resolve => { completeFirst = resolve; }))
        .mockImplementationOnce(() => new Promise(resolve => { completeSecond = resolve; }));
    const onOutcome = jest.fn();
    const {container} = render(<Provider store={store}>
        <EditorTopNavigationBar onBrowserTaskOutcome={onOutcome}/>
    </Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));
    fireEvent.click(screen.getByRole('button', {name: '推理 x3'}));
    await waitFor(() => expect(runTask).toHaveBeenCalledTimes(1));

    act(() => {store.dispatch(updateActiveImageIndex(2));});
    expect(runTask.mock.calls[0][2]()).toBe(false);
    await act(async () => completeFirst(outcome));
    expect(runTask.mock.calls[1][0].id).toBe(images[1].id);

    act(() => {
        store.dispatch(setActiveQueueItem('other-dataset'));
        store.dispatch(setActiveQueueItem(originalQueue));
    });
    expect(runTask.mock.calls[1][2]()).toBe(true);
    await act(async () => completeSecond(outcome));
    expect(runTask).toHaveBeenCalledTimes(2);
    expect(onOutcome.mock.calls).toEqual([[images[0].id, null], [images[0].id, outcome]]);
    expect(store.getState().notifications.queue[0]?.i18nHeader).toBe('aiInference.cancelled');
});

it('sends browser inference results to the canvas instead of opening a dialog', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'cat.jpg'));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    const outcome = {title: 'Pose：1 人', detail: '骨架预览', preview: 'data:image/png;base64,preview'};
    jest.mocked(runBrowserTask).mockResolvedValue(outcome);
    const onOutcome = jest.fn();
    const {container} = render(<Provider store={store}>
        <EditorTopNavigationBar onBrowserTaskOutcome={onOutcome}/>
    </Provider>);
    const toolbarModel = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(toolbarModel);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-pose(姿态估计)'}));
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));});
    expect(runBrowserTask).toHaveBeenCalledWith(image, 'yolo26n-pose.onnx', expect.any(Function));
    expect(onOutcome.mock.calls).toEqual([[image.id, null], [image.id, outcome]]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps the model selector text unchanged while inference is running', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'sample.png'));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    let complete!: (outcome: {title: string; detail: string}) => void;
    jest.mocked(runBrowserTask).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));
    fireEvent.click(screen.getByRole('button', {name: '推理 x1'}));
    await waitFor(() => expect(runBrowserTask).toHaveBeenCalledWith(image, 'yolo26n-depth.onnx', expect.any(Function)));

    expect(screen.getByRole('button', {name: '停止'})).toBeEnabled();
    act(() => reportBrowserModelStage('download'));
    expect(screen.getByRole('button', {name: '停止'})).toBeInTheDocument();
    act(() => reportBrowserModelStage('prepare'));
    expect(screen.getByRole('button', {name: '停止'})).toBeInTheDocument();
    act(() => reportBrowserModelStage('infer'));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.inProgress', inferenceModel: 'yolo26n-depth',
        inferenceTask: 'depth', currentStep: 2,
    });
    expect(model).toHaveAttribute('title', 'yolo26n-depth(深度估计)');
    expect(model).toHaveTextContent('yolo26n-depth(深度估计)');
    const stop = screen.getByRole('button', {name: '停止'});
    expect(stop).toBeEnabled();
    expect(screen.queryByRole('button', {name: '推理中'})).not.toBeInTheDocument();

    await act(async () => complete({title: 'ok', detail: 'ok'}));
    expect(screen.getByRole('button', {name: '推理 x1'})).toBeInTheDocument();
});

it('retains a separate named result for each model in a seven-model run', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'sample.png'));
    image.labelRects.push({
        id: 'sam-prompt', labelId: null, isVisible: true, isPrompt: true, promptLabel: 'positive',
        rect: {x: 10, y: 10, width: 1, height: 1},
        isCreatedByAI: false, status: LabelStatus.ACCEPTED, suggestedLabel: null,
    });
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(runBrowserTask).mockClear().mockResolvedValue({title: 'ok', detail: 'ok'});
    jest.mocked(recognizeCurrentImage).mockClear();
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    expect(screen.queryByRole('checkbox', {name: 'yolo26n-sem(语义分割)'})).not.toBeInTheDocument();
    for (const name of [
        'yolo26n-seg(实例分割)', 'yolo26n-pose(姿态估计)', 'yolo26n-depth(深度估计)',
        'yolo26n-obb(旋转框检测)', 'SAM ViT-B(实例分割)', 'PP-OCRv5 Mobile(字符识别)',
    ]) {
        fireEvent.click(screen.getByRole('checkbox', {name}));
    }
    const detect = jest.spyOn(DetectionAPIDetector, 'predictBatchFromBlobs').mockResolvedValue([[]]);
    const sam = jest.spyOn(SegmentationAPIDetector, 'predictFromBlob').mockResolvedValue([]);
    const resolveFrame = jest.spyOn(SmartAnnotationActions, 'resolveImageBlob').mockResolvedValue(image.fileData);
    try {
        await act(async () => {fireEvent.click(screen.getByRole('button', {name: /推理/}));});
        expect(store.getState().notifications.queue.map(note => [note.inferenceModel, note.i18nHeader])).toEqual([
            'yolo26n', 'yolo26n-seg', 'yolo26n-pose', 'yolo26n-depth',
            'yolo26n-obb', 'SAM ViT-B', 'PP-OCRv5 Mobile',
        ].map(name => [name, 'aiInference.completed']));
    } finally {
        resolveFrame.mockRestore();
        sam.mockRestore();
        detect.mockRestore();
        act(() => {
            store.getState().notifications.queue.forEach(note => store.dispatch(deleteNotificationById(note.id)));
        });
    }
});

it('opens the matching label view when switching between point, rectangle, polygon and all tools', async () => {
    store.dispatch(updateSmartAnnotationActiveStatus(false));
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'empty.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar/></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    jest.useFakeTimers();
    try {
        fireEvent.click(screen.getByAltText('smart-annotation'));
        act(() => { jest.advanceTimersByTime(200); });
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.POINT);
        fireEvent.click(screen.getByAltText('tool-rect'));
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.RECT);
        fireEvent.click(screen.getByAltText('tool-rect'));
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.ALL);
        fireEvent.click(screen.getByAltText('tool-rect'));
        fireEvent.click(screen.getByAltText('tool-polygon'));
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.POLYGON);
        fireEvent.click(screen.getByAltText('tool-polygon'));
        expect(store.getState().labels.activeLabelViewType).toBe(LabelType.ALL);
        expect(screen.queryByAltText('tool-all')).not.toBeInTheDocument();
        const drawingTools = screen.getByAltText('cross-hair').closest('.DrawingToolsWrapper');
        expect(Array.from(drawingTools?.querySelectorAll('img') ?? []).map(image => image.alt)).toEqual([
            'cross-hair', 'smart-annotation', 'tool-rect', 'tool-polygon',
        ]);
        expect(screen.queryByAltText('toggle-ai-labels')).not.toBeInTheDocument();
    } finally {
        jest.useRealTimers();
    }
});
