import {store} from '../../../index';
import {updateImageData, updateActiveImageIndex, updateActiveLabelId, updateHighlightedLabelId} from '../../../store/labels/actionCreators';
import {ViewPortHelper} from '../../helpers/ViewPortHelper';
import {ViewPortActions} from '../../actions/ViewPortActions';
import {EditorData} from '../../../data/EditorData';
import {ImageData} from '../../../store/labels/types';
import {LabelStatus} from '../../../data/enums/LabelStatus';
import {LabelType} from '../../../data/enums/LabelType';
import {EditorModel} from '../../../staticModels/EditorModel';
import {RenderEngineUtil} from '../../../utils/RenderEngineUtil';
import {DrawUtil} from '../../../utils/DrawUtil';
import {GeneralSelector} from '../../../store/selectors/GeneralSelector';
import {LabelsSelector} from '../../../store/selectors/LabelsSelector';
import {AllLabelsRenderEngine} from '../AllLabelsRenderEngine';
import {EditorActions} from '../../actions/EditorActions';
import {OverlayRenderEngine} from '../OverlayRenderEngine';
import {RectRenderEngine} from '../RectRenderEngine';
import {LineRenderEngine} from '../LineRenderEngine';
import {PolygonRenderEngine} from '../PolygonRenderEngine';
import {SmartAnnotationActions} from '../../actions/SmartAnnotationActions';
import {updateCustomCursorStyle} from '../../../store/general/actionCreators';
import {CustomCursorStyle} from '../../../data/enums/CustomCursorStyle';

const data: EditorData = {
    viewPortContentSize: {width: 100, height: 100}, viewPortSize: {width: 100, height: 100},
    realImageSize: {width: 100, height: 100}, defaultRenderImageRect: {x: 0, y: 0, width: 100, height: 100},
    viewPortContentImageRect: {x: 0, y: 0, width: 100, height: 100},
    absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
    activeKeyCombo: [], zoom: 1,
};
const image: ImageData = {
    id: 'image-1', fileData: new File(['image'], 'image.png'), loadStatus: true,
    labelPoints: [], labelLines: [], labelRects: [], labelPolygons: [], labelNameIds: [],
    isVisitedByRoboflowAPI: false,
};

afterEach(() => {
    jest.restoreAllMocks();
    EditorModel.playbackImageData = null;
});

it('includes line labels in the all-labels canvas view', () => {
    EditorModel.playbackImageData = image;
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    jest.spyOn(PolygonRenderEngine.prototype, 'drawExistingLabelsAndActiveEdit').mockImplementation(() => undefined);
    const line = jest.spyOn(LineRenderEngine.prototype, 'drawExistingLabels').mockImplementation(() => undefined);

    new AllLabelsRenderEngine(document.createElement('canvas')).render(data);

    expect(line).toHaveBeenCalledWith(data);
});

it('preserves dashed and per-arrow colors while rejecting malformed overlay geometry', () => {
    EditorModel.playbackImageData = {...image, labelPolygons: [{
        id: 'overlay', labelId: null, isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', vertices: [], extra: {overlays: [
            {type: 'hline', y: 4, color: '#red', dashed: true},
            {type: 'point', x: NaN, y: 1},
            {type: 'arrows', points: [[1, 1, 10, 0, '#blue'], [1]]},
            {type: 'text', x: 5, y: 6, text: 'label', anchor: 'invalid'},
        ]},
    }]};
    jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(point => point);
    const dashed = jest.spyOn(DrawUtil, 'drawDashedLine').mockImplementation(() => undefined);
    const line = jest.spyOn(DrawUtil, 'drawLine').mockImplementation(() => undefined);
    const point = jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const canvas = document.createElement('canvas');
    new OverlayRenderEngine(canvas).render(data);
    expect(dashed).toHaveBeenCalledWith(canvas, {x: 0, y: 4}, {x: 100, y: 4}, '#red', 1.5);
    expect(line).toHaveBeenCalledTimes(3);
    expect(line).toHaveBeenCalledWith(canvas, {x: 1, y: 1}, {x: 11, y: 1}, '#blue', 1.5);
    expect(point).not.toHaveBeenCalled();
    expect(text).toHaveBeenCalledWith(canvas, 'label', 14, {x: 5, y: 6}, '#00d96a', false, 'left');
});

it('preserves label filtering and erases vertices only after dragging', () => {
    EditorModel.playbackImageData = image;
    const smart = jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    const eraser = jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.RECT);
    const rect = jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    const smartRect = jest.spyOn(RectRenderEngine.prototype, 'render').mockImplementation(() => undefined);
    const polygon = jest.spyOn(PolygonRenderEngine.prototype, 'drawExistingLabels').mockImplementation(() => undefined);
    const brush = jest.spyOn(PolygonRenderEngine.prototype, 'drawFineEraserBrush').mockImplementation(() => undefined);
    const erase = jest.spyOn(PolygonRenderEngine.prototype, 'eraseVerticesNearPointAll').mockImplementation(() => undefined);
    const canvas = document.createElement('canvas');
    const engine = new AllLabelsRenderEngine(canvas);
    engine.render(data);
    expect(rect).toHaveBeenCalledTimes(1);
    expect(polygon).not.toHaveBeenCalled();
    smart.mockReturnValue(true);
    eraser.mockReturnValue(true);
    engine.render(data);
    expect(smartRect).toHaveBeenCalledTimes(1);
    expect(polygon).toHaveBeenCalledTimes(1);
    expect(brush).not.toHaveBeenCalled();
    smart.mockReturnValue(false);
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0}),
    });
    engine.update(at('mousemove', 10, 10));
    expect(erase).not.toHaveBeenCalled();
    engine.update(at('mousedown', 10, 10));
    engine.update(at('mousemove', 25, 10));
    engine.update(at('mouseup', 25, 10));
    engine.update(at('mousemove', 30, 10));
    expect(erase).toHaveBeenCalledTimes(2);
});

it('erases a whole shape on click but keeps dragging local', () => {
    EditorModel.playbackImageData = image;
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(true);
    const rectErase = jest.spyOn(RectRenderEngine.prototype, 'eraserClick').mockReturnValue(true);
    const vertexErase = jest.spyOn(PolygonRenderEngine.prototype, 'eraseVerticesNearPointAll').mockImplementation(() => undefined);
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0}),
    });

    engine.update(at('mousedown', 10, 10));
    expect(rectErase).not.toHaveBeenCalled();
    engine.update(at('mouseup', 10, 10));
    expect(rectErase).toHaveBeenCalledTimes(1);
    expect(vertexErase).not.toHaveBeenCalled();

    engine.update(at('mousedown', 20, 20));
    engine.update(at('mousemove', 30, 20));
    engine.update(at('mouseup', 30, 20));
    expect(rectErase).toHaveBeenCalledTimes(1);
    expect(vertexErase).toHaveBeenCalledTimes(2);

    engine.update(at('mousedown', 110, 110));
    engine.update(at('mouseup', 110, 110));
    expect(rectErase).toHaveBeenCalledTimes(1);
});

it('shows a normal point and its name in the all-labels view', () => {
    EditorModel.playbackImageData = {...image, id: 'named-point', labelPoints: [{
        id: 'point', labelId: 'ship', isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 50, y: 50},
    }]};
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(LabelsSelector, 'getLabelNameById').mockReturnValue({id: 'ship', name: 'ship', color: '#00ff00'});
    jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);

    new AllLabelsRenderEngine(document.createElement('canvas')).render(data);

    expect(text.mock.calls.map(call => call[1])).toContain('ship');
});

it('draws grouped Pose joints with their label colors and names without joining different people', () => {
    const point = (id: string, group: string, keypointIndex: number, x: number) => ({
        id, labelId: `joint-${keypointIndex}`, isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '',
        point: {x, y: 20}, poseGroupId: group, keypointIndex,
    });
    EditorModel.playbackImageData = {...image, id: 'pose-overlay', labelPoints: [
        point('shoulder', 'first', 5, 10), point('elbow', 'first', 7, 20),
        point('wrist', 'first', 9, 30), point('other-shoulder', 'second', 5, 40),
    ]};
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEnablePerClassColorationStatus').mockReturnValue(true);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(LabelsSelector, 'getLabelNameById').mockImplementation(id => ({
        id, name: `name-${id}`, color: id === 'joint-5' ? '#ff0000' : '#00ff00',
    }));
    jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(value => value);
    const line = jest.spyOn(DrawUtil, 'drawLine').mockImplementation(() => undefined);
    const circle = jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    const background = jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const canvas = document.createElement('canvas');

    new AllLabelsRenderEngine(canvas).render(data);

    expect(line).toHaveBeenCalledTimes(2);
    expect(line).toHaveBeenCalledWith(canvas, {x: 10, y: 20}, {x: 20, y: 20}, '#00e691', 2);
    expect(circle).toHaveBeenCalledTimes(4);
    expect(circle).toHaveBeenCalledWith(canvas, {x: 10, y: 20}, 3.5, '#ff0000');
    expect(circle).toHaveBeenCalledWith(canvas, {x: 20, y: 20}, 3.5, '#00ff00');
    expect(background).toHaveBeenCalledTimes(4);
    expect(background).toHaveBeenCalledWith(canvas, expect.any(Object), '#ff0000');
    expect(text).toHaveBeenCalledWith(canvas, 'name-joint-5', 10, expect.any(Object), '#ffffff', false, 'left');
});

it('uses neutral Pose colors when class coloring is disabled', () => {
    const point = {
        id: 'joint', labelId: 'nose', isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 20, y: 20},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    EditorModel.playbackImageData = {...image, labelPoints: [point]};
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEnablePerClassColorationStatus').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(LabelsSelector, 'getLabelNameById').mockReturnValue({id: 'nose', name: 'nose', color: '#ff0000'});
    jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(value => value);
    const circle = jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
    const background = jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
    const text = jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
    const canvas = document.createElement('canvas');
    new AllLabelsRenderEngine(canvas).render(data);
    expect(circle).toHaveBeenCalledWith(canvas, {x: 20, y: 20}, 3.5, '#ffffff');
    expect(background).toHaveBeenCalledWith(canvas, expect.any(Object), '#ffffff');
    expect(text).toHaveBeenCalledWith(canvas, 'nose', 10, expect.any(Object), '#000000', false, 'left');
});

it('drags an existing Pose joint in the all-label view without panning or creating a point', () => {
    const point = {
        id: 'joint', labelId: 'nose', isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 20, y: 20},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    store.dispatch(updateImageData([{...image, labelPoints: [point]}]));
    store.dispatch(updateActiveImageIndex(0));
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getImageDragModeStatus').mockReturnValue(false);
    const pan = jest.spyOn(ViewPortHelper.prototype, 'update').mockImplementation(() => undefined);
    EditorModel.viewPortHelper = new ViewPortHelper();
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0})});

    engine.update(at('mousedown', 20, 20));
    engine.update(at('mousemove', 35, 40));
    expect(pan).not.toHaveBeenCalled();
    engine.update(at('mouseup', 35, 40));

    const saved = LabelsSelector.getActiveImageData();
    expect(saved.labelPoints).toHaveLength(1);
    expect(saved.labelPoints[0].point).toEqual({x: 35, y: 40});
    expect(store.getState().labels.activeLabelId).toBe('joint');
    expect(EditorModel.viewPortActionsDisabled).toBe(false);
    engine.update(at('mousedown', 80, 80));
    expect(pan).not.toHaveBeenCalled();
});

it('moves a Pose joint from its offset label without jumping to the pointer', () => {
    const point = {
        id: 'joint', labelId: 'nose', isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 50, y: 50},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    store.dispatch(updateImageData([{...image, labelPoints: [point]}]));
    store.dispatch(updateActiveImageIndex(0));
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(EditorActions, 'getEditorData').mockReturnValue(data);
    const canvas = document.createElement('canvas');
    const engine = new AllLabelsRenderEngine(canvas);
    engine.startPosePointDragFromLabel('joint', 40, 42);
    engine.update({...data, mousePositionOnViewPortContent: {x: 55, y: 62},
        event: new MouseEvent('mouseup', {button: 0})});
    expect(LabelsSelector.getActiveImageData().labelPoints[0].point).toEqual({x: 65, y: 70});
    expect(EditorModel.viewPortActionsDisabled).toBe(false);
});


it('keeps SAM point clicks and ignores point-tool drags', () => {
    jest.spyOn(GeneralSelector, 'getImageDragModeStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(true);
    jest.spyOn(GeneralSelector, 'getSamNegativeMode').mockReturnValue(true);
    jest.spyOn(LabelsSelector, 'getActiveImageData').mockReturnValue({...image, labelRects: []});
    jest.spyOn(LabelsSelector, 'getActiveRectLabel').mockReturnValue(null);
    jest.spyOn(RenderEngineUtil, 'isMouseOverImage').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'isMouseOverCanvas').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'transferPointFromViewPortContentToImage').mockImplementation(point => point);
    const point = jest.spyOn(SmartAnnotationActions, 'addPoint').mockImplementation(() => undefined);
    const bbox = jest.spyOn(SmartAnnotationActions, 'addBbox').mockImplementation(() => undefined);
    const engine = new RectRenderEngine(document.createElement('canvas'));
    const start = {...data, mousePositionOnViewPortContent: {x: 10, y: 10}};
    engine.mouseDownHandler({...start, event: new MouseEvent('mousedown', {button: 2})});
    engine.mouseUpHandler({...start, event: new MouseEvent('mouseup', {button: 2})});
    expect(point).toHaveBeenCalledTimes(1);
    expect(point).toHaveBeenCalledWith({x: 10, y: 10}, true);
    point.mockClear();
    engine.mouseDownHandler({...start, event: new MouseEvent('mousedown', {button: 1})});
    expect(point).not.toHaveBeenCalled();
    engine.mouseDownHandler({...start, event: new MouseEvent('mousedown', {button: 0})});
    engine.mouseUpHandler({...start, mousePositionOnViewPortContent: {x: 13, y: 10}});
    expect(point).toHaveBeenCalledWith({x: 10, y: 10}, true);
    engine.mouseDownHandler({...start, event: new MouseEvent('mousedown', {button: 0})});
    engine.mouseUpHandler({...start, mousePositionOnViewPortContent: {x: 20, y: 30}});
    expect(bbox).not.toHaveBeenCalled();
    expect(point).toHaveBeenCalledTimes(1);
    expect(engine.isInProgress()).toBe(false);
});

it('does not draw the SAM point-tool drag as a dashed rectangle', () => {
    jest.spyOn(GeneralSelector, 'getImageDragModeStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'isMouseOverImage').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'isMouseOverCanvas').mockReturnValue(true);
    jest.spyOn(LabelsSelector, 'getActiveRectLabel').mockReturnValue(null);
    EditorModel.playbackImageData = {...image, labelRects: []};
    const canvas = document.createElement('canvas');
    const strokeRect = jest.fn();
    jest.spyOn(canvas, 'getContext').mockReturnValue({strokeRect, save: jest.fn(),
        restore: jest.fn(), setLineDash: jest.fn()} as never);
    const engine = new RectRenderEngine(canvas);
    engine.mouseDownHandler({...data, mousePositionOnViewPortContent: {x: 10, y: 10},
        event: new MouseEvent('mousedown', {button: 0})});
    engine.drawRectsAndInProgress({...data, mousePositionOnViewPortContent: {x: 30, y: 30}});
    expect(strokeRect).not.toHaveBeenCalled();
});

it('uses an idle drag marquee to select visible labels in the current view', () => {
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(RenderEngineUtil, 'isMouseOverImage').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(point => point);
    jest.spyOn(RectRenderEngine.prototype, 'getEditableRectUnderMouse').mockReturnValue(null);
    jest.spyOn(PolygonRenderEngine.prototype, 'getPolygonIdUnderMouse').mockReturnValue(null);
    const label = (id: string, x: number, isVisible = true) => ({
        id, labelId: null, isVisible, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', rect: {x, y: 10, width: 12, height: 12},
    });
    EditorModel.playbackImageData = {...image, labelRects: [
        label('first', 10), label('second', 27), label('hidden', 20, false), label('outside', 70),
    ]};
    const canvas = document.createElement('canvas');
    const engine = new AllLabelsRenderEngine(canvas);
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0}),
    });
    engine.update(at('mousedown', 4, 4));
    engine.update(at('mousemove', 45, 28));
    expect(engine.isInProgress()).toBe(true);
    const strokeRect = jest.fn();
    jest.spyOn(canvas, 'getContext')
        .mockReturnValue({save: jest.fn(), restore: jest.fn(), setLineDash: jest.fn(), strokeRect} as never);
    jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    jest.spyOn(PolygonRenderEngine.prototype, 'drawExistingLabelsAndActiveEdit').mockImplementation(() => undefined);
    jest.spyOn(PolygonRenderEngine.prototype, 'isPolygonEdgeUnderMouse').mockReturnValue(false);
    engine.render(at('mousemove', 45, 28));
    expect(strokeRect).toHaveBeenCalledWith(4, 4, 41, 24);
    engine.update(at('mouseup', 45, 28));
    expect(store.getState().labels.selectedLabelIds).toEqual(['first', 'second']);
    expect(store.getState().labels.activeLabelId).toBe('first');
    engine.update(at('mousedown', 4, 4));
    engine.update(at('mouseup', 4, 4));
    expect(store.getState().labels.selectedLabelIds).toEqual([]);
});

it('includes polygon and Pose points in a marquee while respecting the label view', () => {
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    const view = jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(RenderEngineUtil, 'isMouseOverImage').mockReturnValue(true);
    jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(point => point);
    jest.spyOn(RectRenderEngine.prototype, 'getEditableRectUnderMouse').mockReturnValue(null);
    jest.spyOn(PolygonRenderEngine.prototype, 'getPolygonIdUnderMouse').mockReturnValue(null);
    EditorModel.playbackImageData = {...image,
        labelPolygons: [{id: 'polygon', labelId: null, isVisible: true, isCreatedByAI: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: '',
            vertices: [{x: 10, y: 10}, {x: 20, y: 10}, {x: 20, y: 20}]}],
        labelPoints: [{id: 'joint', labelId: null, isVisible: true, isCreatedByAI: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 30, y: 20},
            poseGroupId: 'person', keypointIndex: 0}],
    };
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0}),
    });
    engine.update(at('mousedown', 2, 2));
    engine.update(at('mouseup', 40, 30));
    expect(store.getState().labels.selectedLabelIds).toEqual(['polygon', 'joint']);
    view.mockReturnValue(LabelType.POINT);
    engine.update(at('mousedown', 2, 2));
    engine.update(at('mouseup', 40, 30));
    expect(store.getState().labels.selectedLabelIds).toEqual(['joint']);
});


it('moves polygons by scaled displacement after restoring label drag mode', () => {
    jest.spyOn(GeneralSelector, 'getImageDragModeStatus').mockReturnValue(true);
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    const polygon = {
        id: 'polygon', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: '',
        vertices: [{x: 20, y: 20}, {x: 60, y: 20}, {x: 20, y: 60}],
    };
    const previous = store.getState().labels;
    const previousDisabled = EditorModel.viewPortActionsDisabled;
    store.dispatch(updateImageData([{...image, labelPolygons: [polygon]}]));
    store.dispatch(updateActiveImageIndex(0));
    const engine = new RectRenderEngine(document.createElement('canvas'));
    const shifted = {
        ...data, realImageSize: {width: 200, height: 200},
        viewPortContentImageRect: {x: 40, y: 30, width: 100, height: 100},
    };
    try {
        engine.update({...shifted, mousePositionOnViewPortContent: {x: 50, y: 40},
            event: new MouseEvent('mousedown', {button: 0})});
        engine.update({...shifted, mousePositionOnViewPortContent: {x: 60, y: 45},
            event: new MouseEvent('mousemove')});
        expect(LabelsSelector.getActiveImageData().labelPolygons[0].vertices)
            .toEqual([{x: 40, y: 30}, {x: 80, y: 30}, {x: 40, y: 70}]);
        engine.update({...shifted, mousePositionOnViewPortContent: {x: 65, y: 50},
            event: new MouseEvent('mousemove')});
        const moved = LabelsSelector.getActiveImageData().labelPolygons[0].vertices;
        expect(moved).toEqual([{x: 50, y: 40}, {x: 90, y: 40}, {x: 50, y: 80}]);
        engine.update({...shifted, mousePositionOnViewPortContent: {x: 65, y: 50},
            event: new MouseEvent('mouseup')});
        engine.update({...shifted, mousePositionOnViewPortContent: {x: 70, y: 60},
            event: new MouseEvent('mousemove')});
        expect(LabelsSelector.getActiveImageData().labelPolygons[0].vertices).toEqual(moved);
        expect(EditorModel.viewPortActionsDisabled).toBe(false);
    } finally {
        store.dispatch(updateImageData(previous.imagesData));
        store.dispatch(updateActiveImageIndex(previous.activeImageIndex));
        store.dispatch(updateActiveLabelId(previous.activeLabelId));
        store.dispatch(updateHighlightedLabelId(previous.highlightedLabelId));
        EditorModel.viewPortActionsDisabled = previousDisabled;
    }
});

it('keeps the default ALL view ready for label editing without panning on a left drag', () => {
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    const scroll = jest.spyOn(ViewPortActions, 'setScrollPosition').mockImplementation(() => undefined);
    const previousHelper = EditorModel.viewPortHelper;
    const previousCanvas = EditorModel.canvas;
    EditorModel.viewPortHelper = new ViewPortHelper();
    EditorModel.canvas = document.createElement('canvas');
    const engine = new AllLabelsRenderEngine(EditorModel.canvas);
    const panning = {...data, absoluteViewPortContentScrollPosition: {x: 50, y: 60}};
    try {
        engine.update({...panning, event: new MouseEvent('mousedown', {screenX: 100, screenY: 100})});
        engine.update({...panning, event: new MouseEvent('mousemove', {screenX: 110, screenY: 105})});
        expect(scroll).not.toHaveBeenCalled();
        engine.update({...panning, event: new MouseEvent('mouseup')});
        engine.update({...panning, event: new MouseEvent('mousemove', {screenX: 120, screenY: 110})});
        expect(scroll).not.toHaveBeenCalled();
    } finally {
        EditorModel.viewPortHelper = previousHelper;
        EditorModel.canvas = previousCanvas;
    }
});

it('restores the point cursor and coordinates when hovering an empty image', () => {
    const previous = store.getState().labels;
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    store.dispatch(updateCustomCursorStyle(CustomCursorStyle.GRAB));
    jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getTrackingMode').mockReturnValue(false);
    jest.spyOn(GeneralSelector, 'getEraserMode').mockReturnValue(false);
    jest.spyOn(LabelsSelector, 'getActiveLabelViewType').mockReturnValue(LabelType.ALL);
    jest.spyOn(RectRenderEngine.prototype, 'drawExistingRects').mockImplementation(() => undefined);
    jest.spyOn(PolygonRenderEngine.prototype, 'drawExistingLabelsAndActiveEdit').mockImplementation(() => undefined);
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    try {
        engine.render({...data, mousePositionOnViewPortContent: {x: 50, y: 50}});
        expect(store.getState().general.customCursorStyle).toBe(CustomCursorStyle.DEFAULT);
    } finally {
        store.dispatch(updateImageData(previous.imagesData));
        store.dispatch(updateActiveImageIndex(previous.activeImageIndex));
        store.dispatch(updateCustomCursorStyle(CustomCursorStyle.DEFAULT));
    }
});

it('edits an existing rectangle from the default tool without creating another label', () => {
    const rect = {
        id: 'rect-1', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: '',
        rect: {x: 20, y: 20, width: 30, height: 30},
    };
    const previous = store.getState().labels;
    store.dispatch(updateImageData([{...image, labelRects: [rect]}]));
    store.dispatch(updateActiveImageIndex(0));
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0})});
    try {
        engine.update(at('mousedown', 20, 35));
        engine.update(at('mousemove', 25, 35));
        engine.update(at('mouseup', 25, 35));
        expect(LabelsSelector.getActiveImageData().labelRects).toHaveLength(1);
        expect(LabelsSelector.getActiveImageData().labelRects[0].rect.x).toBe(25);
        expect(store.getState().labels.activeLabelId).toBe('rect-1');
    } finally {
        store.dispatch(updateImageData(previous.imagesData));
        store.dispatch(updateActiveImageIndex(previous.activeImageIndex));
        store.dispatch(updateActiveLabelId(previous.activeLabelId));
        EditorModel.viewPortActionsDisabled = false;
    }
});

it('edits a polygon vertex from the default tool without starting a new polygon', () => {
    const polygon = {
        id: 'poly-1', labelId: null, isVisible: true, isCreatedByAI: false,
        status: LabelStatus.ACCEPTED, suggestedLabel: '',
        vertices: [{x: 20, y: 20}, {x: 60, y: 20}, {x: 20, y: 60}],
    };
    const previous = store.getState().labels;
    store.dispatch(updateImageData([{...image, labelPolygons: [polygon]}]));
    store.dispatch(updateActiveImageIndex(0));
    const engine = new AllLabelsRenderEngine(document.createElement('canvas'));
    const at = (type: string, x: number, y: number) => ({...data,
        mousePositionOnViewPortContent: {x, y}, event: new MouseEvent(type, {button: 0})});
    try {
        engine.update(at('mousedown', 20, 20));
        engine.update(at('mousemove', 25, 25));
        engine.update(at('mouseup', 25, 25));
        expect(LabelsSelector.getActiveImageData().labelPolygons).toHaveLength(1);
        expect(LabelsSelector.getActiveImageData().labelPolygons[0].vertices[0]).toEqual({x: 25, y: 25});
        expect(store.getState().labels.activeLabelId).toBe('poly-1');
    } finally {
        store.dispatch(updateImageData(previous.imagesData));
        store.dispatch(updateActiveImageIndex(previous.activeImageIndex));
        store.dispatch(updateActiveLabelId(previous.activeLabelId));
        EditorModel.viewPortActionsDisabled = false;
    }
});
