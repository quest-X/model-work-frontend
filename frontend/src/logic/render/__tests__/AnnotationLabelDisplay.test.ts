import {DrawUtil} from '../../../utils/DrawUtil';
import {LabelStatus} from '../../../data/enums/LabelStatus';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {LabelsSelector} from '../../../store/selectors/LabelsSelector';
import {GeneralSelector} from '../../../store/selectors/GeneralSelector';
import {EditorData} from '../../../data/EditorData';
import {ImageData, LabelRect} from '../../../store/labels/types';
import {RectRenderEngine} from '../RectRenderEngine';
import {PointRenderEngine} from '../PointRenderEngine';
import {LineRenderEngine} from '../LineRenderEngine';
import {PolygonLabelRenderUtil} from '../PolygonLabelRenderUtil';
import {EditorModel} from '../../../staticModels/EditorModel';
import {store} from '../../../index';

const data: EditorData = {
    viewPortContentSize: {width: 200, height: 200}, viewPortSize: {width: 200, height: 200},
    realImageSize: {width: 200, height: 200}, defaultRenderImageRect: {x: 0, y: 0, width: 200, height: 200},
    viewPortContentImageRect: {x: 0, y: 0, width: 200, height: 200},
    absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
    activeKeyCombo: [], zoom: 1,
};

afterEach(() => {
    jest.restoreAllMocks();
    EditorModel.playbackImageData = null;
});

it('draws SAM prompts when segmentation is visible even if detection labels are hidden', () => {
    const canvas = document.createElement('canvas');
    const context = {
        save: jest.fn(), restore: jest.fn(), setLineDash: jest.fn(),
        beginPath: jest.fn(), arc: jest.fn(), fill: jest.fn(), stroke: jest.fn(),
    };
    jest.spyOn(canvas, 'getContext').mockReturnValue(context as never);
    jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const prompt: LabelRect = {
        id: 'prompt', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: null,
        rect: {x: 40, y: 40, width: 10, height: 10}, isPrompt: true,
        promptLabel: 'positive',
    };
    EditorModel.playbackImageData = {
        id: 'image', fileData: new File(['image'], 'image.png'), loadStatus: true,
        labelRects: [prompt], labelPoints: [], labelLines: [], labelPolygons: [], labelNameIds: [],
        isVisitedByRoboflowAPI: false,
    };
    const state = store.getState();
    const visibility = {aiLabelsVisible: false, segmentationLabelsVisible: true, inferenceHistory: []};
    jest.spyOn(store, 'getState').mockImplementation(() => ({
        ...state, ai: {...state.ai, imageAIStates: new Map([['image', visibility]])},
    }));
    const engine = new RectRenderEngine(canvas);

    engine.drawExistingRects(data);
    expect(context.arc).toHaveBeenCalledTimes(2);
    expect(text).toHaveBeenCalledWith(canvas,
        LanguageConfig[Language.CHINESE].labelTypes.positivePointPrompt,
        expect.any(Number), expect.any(Object), expect.any(String), true, 'left');

    visibility.segmentationLabelsVisible = false;
    context.arc.mockClear();
    text.mockClear();
    engine.drawExistingRects(data);
    expect(context.arc).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
});

it('applies detection visibility to point and line canvas labels', () => {
    const canvas = document.createElement('canvas');
    const image: ImageData = {
        id: 'point-line-image', fileData: new File(['image'], 'image.png'), loadStatus: true,
        labelRects: [], labelPolygons: [], labelNameIds: [], isVisitedByRoboflowAPI: false,
        labelPoints: [{id: 'point', labelId: null, isVisible: true, isCreatedByAI: false,
            status: LabelStatus.ACCEPTED, suggestedLabel: null, point: {x: 30, y: 30}}],
        labelLines: [{id: 'line', labelId: null, isVisible: true, isCreatedByAI: false,
            status: LabelStatus.ACCEPTED, suggestedLabel: null,
            line: {start: {x: 10, y: 10}, end: {x: 20, y: 20}}}],
    };
    jest.spyOn(LabelsSelector, 'getActiveImageData').mockReturnValue(image);
    const state = store.getState();
    const visibility = {aiLabelsVisible: false, segmentationLabelsVisible: true, inferenceHistory: []};
    jest.spyOn(store, 'getState').mockImplementation(() => ({
        ...state, ai: {...state.ai, imageAIStates: new Map([[image.id, visibility]])},
    }));
    const circle = jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    const line = jest.spyOn(DrawUtil, 'drawLine').mockImplementation(() => undefined);
    jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const pointEngine = new PointRenderEngine(canvas);
    const lineEngine = new LineRenderEngine(canvas);

    pointEngine.render(data);
    lineEngine.drawExistingLabels(data);
    expect(circle).not.toHaveBeenCalled();
    expect(line).not.toHaveBeenCalled();

    visibility.aiLabelsVisible = true;
    pointEngine.render(data);
    lineEngine.drawExistingLabels(data);
    expect(circle).toHaveBeenCalled();
    expect(line).toHaveBeenCalled();
});

it('draws the positive and negative SAM prompt names beside their dots', () => {
    const canvas = document.createElement('canvas');
    jest.spyOn(canvas, 'getContext').mockReturnValue({
        save: jest.fn(), restore: jest.fn(), setLineDash: jest.fn(),
        beginPath: jest.fn(), arc: jest.fn(), fill: jest.fn(), stroke: jest.fn(),
    } as never);
    jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const engine = new RectRenderEngine(canvas);
    const prompt: LabelRect = {
        id: 'prompt', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: null,
        rect: {x: 40, y: 40, width: 10, height: 10}, isPrompt: true,
        promptLabel: 'positive',
    };

    engine['drawPromptRect'](prompt, data);
    engine['drawPromptRect']({...prompt, promptLabel: 'negative'}, data);

    expect(text.mock.calls.map(call => call[1])).toEqual([
        LanguageConfig[Language.CHINESE].labelTypes.positivePointPrompt,
        LanguageConfig[Language.CHINESE].labelTypes.negativePointPrompt,
    ]);
});

it('draws a normal point name and gives an unnamed point a selectable label', () => {
    const canvas = document.createElement('canvas');
    jest.spyOn(LabelsSelector, 'getLabelNameById').mockReturnValue({id: 'ship', name: 'ship', color: '#00ff00'});
    jest.spyOn(GeneralSelector, 'getEnablePerClassColorationStatus').mockReturnValue(true);
    jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const engine = new PointRenderEngine(canvas);
    const point = {
        id: 'point', labelId: 'ship', isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: null, point: {x: 50, y: 50},
    };

    engine['renderPoint'](point, false, data);
    engine['renderPoint']({...point, labelId: null}, false, data);

    expect(text.mock.calls.map(call => call[1])).toEqual([
        'ship', LanguageConfig[Language.CHINESE].selectLabel,
    ]);
});

it('shows a selectable label instead of none on an unnamed polygon', () => {
    const polygon = {
        id: 'polygon', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: null,
        vertices: [{x: 10, y: 10}, {x: 30, y: 10}, {x: 20, y: 30}],
    };
    expect(PolygonLabelRenderUtil.getLabelText(polygon, [])).toBe(LanguageConfig[Language.CHINESE].selectLabel);
    expect(PolygonLabelRenderUtil.getLabelText(polygon, [], Language.ENGLISH))
        .toBe(LanguageConfig[Language.ENGLISH].selectLabel);
});

it('adds the saved confidence to a rotated-box label when a score exists', () => {
    const polygon = {
        id: 'ship', labelId: 'ship', isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: null, vertices: [],
        extra: {obb: {classId: 6, modelName: 'yolo26n-obb.onnx'}},
        confidence: .854,
    };
    const names = [{id: 'ship', name: 'ship'}];
    expect(PolygonLabelRenderUtil.getLabelText(polygon, names)).toBe('ship 85.4%');
    expect(PolygonLabelRenderUtil.getLabelText({...polygon, confidence: undefined}, names)).toBe('ship');
    expect(PolygonLabelRenderUtil.getLabelText({...polygon, extra: undefined}, names)).toBe('ship');
});
