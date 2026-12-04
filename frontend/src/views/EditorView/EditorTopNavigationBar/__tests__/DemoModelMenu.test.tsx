import React from 'react';
import {Provider} from 'react-redux';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../testUtils/storeStub';
import EditorTopNavigationBar from '../EditorTopNavigationBar';
import {getBrowserDetector} from '../../../../demo/BrowserObjectDetector';
import {CallModelPopup} from '../../../PopupView/CallModelPopup/CallModelPopup';
import {recognizeCurrentImage} from '../../../../logic/actions/BrowserOcrActions';
import {runBrowserTask} from '../../../../logic/actions/BrowserTaskActions';
import {reportBrowserModelStage} from '../../../../demo/BrowserModelStage';
import {updateActiveImageIndex, updateImageData} from '../../../../store/labels/actionCreators';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {Language} from '../../../../data/LanguageConfig';
import {LabelType} from '../../../../data/enums/LabelType';
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {updateEraserMode, updateLanguage, updateSmartAnnotationActiveStatus} from '../../../../store/general/actionCreators';

jest.mock('../../../../logic/actions/BrowserOcrActions', () => ({recognizeCurrentImage: jest.fn().mockResolvedValue(1)}));
jest.mock('../../../../logic/actions/BrowserTaskActions', () => ({runBrowserTask: jest.fn()}));

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));

beforeEach(() => {
    store.dispatch(updateLanguage(Language.CHINESE));
    global.fetch = jest.fn().mockImplementation(async (input: string) => ({
        json: async () => input.endsWith('/health')
            ? {model: 'yolo26n.onnx', loaded_models: ['yolo26n.onnx'], model_tasks: {'yolo26n.onnx': 'detect'}}
            : {models: []},
    }));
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
    expect(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'})).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'yolo26n-cls(图像分类)'})).not.toBeInTheDocument();
    expect(screen.queryByText(/yolo26n-sem/)).not.toBeInTheDocument();
    expect(screen.queryByText(/外部模型/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-pose(姿态估计)'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'SAM ViT-B(实例分割)'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(文字识别)'}));
    expect(screen.getByText(/已选模型 \(4\)/)).toBeInTheDocument();
    expect(getBrowserDetector()).toBe('yolo26n.onnx');

});

it('keeps checked models when the point tool selects SAM', async () => {
    store.dispatch(updateSmartAnnotationActiveStatus(false));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(文字识别)'}));
    expect(screen.getByText('已选模型 (2)')).toBeInTheDocument();
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('button', {name: '更多工具'}));
    fireEvent.click(screen.getByAltText('smart-annotation'));
    await waitFor(() => expect(model).toHaveAttribute('title', 'SAM ViT-B(实例分割)'));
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
        'Ultralytics', 'Meta', 'Baidu',
    ]);
    expect(screen.getByRole('radio', {name: 'PP-OCRv5 Mobile(文字识别)'})).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(7);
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

it('runs the selected OCR model on the current media through the inference button', async () => {
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'text.png'))]));
    store.dispatch(updateActiveImageIndex(0));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const toolbarModel = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(toolbarModel).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(toolbarModel);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(文字识别)'}));
    expect(toolbarModel).toHaveAttribute('title', 'PP-OCRv5 Mobile(文字识别)');
    expect(screen.getByText(/已选模型 \(1\)/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', {name: '推理 x1'})); });
    expect(recognizeCurrentImage).toHaveBeenCalledWith(expect.objectContaining({fileData: expect.any(File)}), expect.any(AbortSignal));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.completed', description: '识别到 1 个文字区域',
    });
    expect(store.getState().general.activePopupType).toBeNull();
    expect(jest.mocked(fetch).mock.calls.every(([input]) => !String(input).includes('/switch-model'))).toBe(true);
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
    expect(runBrowserTask).toHaveBeenCalledWith(image, 'yolo26n-pose.onnx');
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
    await waitFor(() => expect(runBrowserTask).toHaveBeenCalledWith(image, 'yolo26n-depth.onnx'));

    act(() => reportBrowserModelStage('infer'));
    expect(store.getState().notifications.queue[0]).toMatchObject({
        i18nHeader: 'aiInference.inProgress', inferenceModel: 'yolo26n-depth',
        inferenceTask: 'depth', currentStep: 2,
    });
    expect(model).toHaveAttribute('title', 'yolo26n-depth(深度估计)');
    expect(model).toHaveTextContent('yolo26n-depth(深度估计)');
    expect(screen.getByRole('button', {name: '推理中'})).toBeInTheDocument();

    await act(async () => complete({title: 'ok', detail: 'ok'}));
});

it('runs selected task models and OCR in order', async () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['pixels'], 'sample.png'));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    jest.mocked(runBrowserTask).mockClear().mockResolvedValue({title: 'ok', detail: 'ok'});
    jest.mocked(recognizeCurrentImage).mockClear();
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    const model = container.querySelector('[data-action="select-inference-model"]');
    await waitFor(() => expect(model).toHaveAttribute('title', 'yolo26n(目标检测)'));
    fireEvent.click(model);
    fireEvent.click(screen.getAllByRole('checkbox', {name: 'yolo26n(目标检测)'})[0]);
    expect(screen.queryByRole('checkbox', {name: 'yolo26n-sem(语义分割)'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', {name: 'yolo26n-depth(深度估计)'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'PP-OCRv5 Mobile(文字识别)'}));
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: /推理/}));});
    expect(jest.mocked(runBrowserTask).mock.calls.map(call => call[1])).toEqual([
        'yolo26n-depth.onnx',
    ]);
    expect(recognizeCurrentImage).toHaveBeenCalledTimes(1);
    expect(jest.mocked(runBrowserTask).mock.invocationCallOrder[0]).toBeLessThan(
        jest.mocked(recognizeCurrentImage).mock.invocationCallOrder[0]);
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
