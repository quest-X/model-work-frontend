import {EditorData} from '../../data/EditorData';
import {BaseRenderEngine} from './BaseRenderEngine';
import {LabelType} from '../../data/enums/LabelType';
import {RectRenderEngine} from './RectRenderEngine';
import {PointRenderEngine} from './PointRenderEngine';
import {LineRenderEngine} from './LineRenderEngine';
import {PolygonRenderEngine} from './PolygonRenderEngine';
import {LabelsSelector} from '../../store/selectors/LabelsSelector';
import {GeneralSelector} from '../../store/selectors/GeneralSelector';
import {EditorModel} from '../../staticModels/EditorModel';
import {store} from '../../index';
import {updateCustomCursorStyle} from '../../store/general/actionCreators';
import {CustomCursorStyle} from '../../data/enums/CustomCursorStyle';
import {RenderEngineUtil} from '../../utils/RenderEngineUtil';
import {LabelActions} from '../actions/LabelActions';
import {EditorActions} from '../actions/EditorActions';
import {COCO_SKELETON_EDGES} from '../../data/Pose';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {DrawUtil} from '../../utils/DrawUtil';
import {ImageData, LabelPoint} from '../../store/labels/types';
import {IPoint} from '../../interfaces/IPoint';
import {IRect} from '../../interfaces/IRect';
import {PosePointRenderUtil} from './PosePointRenderUtil';
import {updateActiveLabelId, updateImageDataById, updateSelectedLabelIds} from '../../store/labels/actionCreators';
import {RectUtil} from '../../utils/RectUtil';
import {CanvasUtil} from '../../utils/CanvasUtil';

/**
 * 全部标签渲染引擎
 * 组合使用所有专门的渲染引擎来显示和编辑所有类型的标签
 *
 * 橡皮擦由 TopNavBar 按钮启停；单击删除整个矩形/多边形，拖动擦除多边形顶点。
 */
export class AllLabelsRenderEngine extends BaseRenderEngine {

    private rectEngine: RectRenderEngine;
    private pointEngine: PointRenderEngine;
    private lineEngine: LineRenderEngine;
    private polygonEngine: PolygonRenderEngine;

    private eraserStart: {x: number; y: number} | null = null;
    private eraserDragging: boolean = false;
    private draggingPosePointId: string | null = null;
    private draggingPoseOffset: {x: number; y: number} = {x: 0, y: 0};
    private editingShape: 'rect' | 'polygon' | null = null;
    private selectionStart: IPoint | null = null;
    private selectionEnd: IPoint | null = null;
    private selectionDragging = false;
    /** 笔刷半径（canvas 像素） */
    private readonly BRUSH_RADIUS = 20;

    public constructor(canvas: HTMLCanvasElement) {
        super(canvas);
        this.labelType = LabelType.ALL;

        // 创建所有专门的渲染引擎实例
        this.rectEngine = new RectRenderEngine(canvas);
        this.pointEngine = new PointRenderEngine(canvas);
        this.lineEngine = new LineRenderEngine(canvas);
        this.polygonEngine = new PolygonRenderEngine(canvas);
    }

    // =================================================================================================================
    // EVENT HANDLERS
    // =================================================================================================================

    public update(data: EditorData): void {
        // 智能标注模式：事件路由到 rectEngine（保留 SAM prompt 劫持）
        if (GeneralSelector.getSmartAnnotationActiveStatus()) {
            this.cancelPoseDrag();
            this.cancelSelectionDrag();
            this.rectEngine.update(data);
            return;
        }

        // 目标跟踪模式：同样路由到 rectEngine，让它的 mouseUpHandler 劫持 bbox 打开 popup
        if (GeneralSelector.getTrackingMode()) {
            this.cancelPoseDrag();
            this.cancelSelectionDrag();
            this.rectEngine.update(data);
            return;
        }

        // 橡皮擦模式
        if (GeneralSelector.getEraserMode()) {
            this.cancelPoseDrag();
            this.cancelSelectionDrag();
            this.updateEraser(data);
            return;
        }

        // 默认是选择和编辑模式。左键拖拽框选标签，平移交给中键。
        const event = data.event as MouseEvent | undefined;
        if (event?.type === 'mousedown' && event.button === 0) {
            const point = this.getPosePointUnderMouse(data);
            if (point) {
                this.startPosePointDrag(point.id, data);
                return;
            }
        }
        if (this.draggingPosePointId) {
            if (event?.type === 'mouseup') {
                const image = LabelsSelector.getActiveImageData();
                const pointId = this.draggingPosePointId;
                this.draggingPosePointId = null;
                EditorActions.setViewPortActionsDisabledStatus(false);
                if (image && data.viewPortContentImageRect) {
                    const snapped = this.getPoseDragPosition(data);
                    const position = RenderEngineUtil.transferPointFromViewPortContentToImage(snapped, data);
                    store.dispatch(updateImageDataById(image.id, {
                        ...image,
                        labelPoints: image.labelPoints.map(point =>
                            point.id === pointId ? {...point, point: position} : point),
                    }));
                }
            }
            return;
        }

        if (this.editingShape) {
            const engine = this.editingShape === 'rect' ? this.rectEngine : this.polygonEngine;
            engine.update(data);
            if (event?.type === 'mouseup') this.editingShape = null;
            return;
        }

        this.updateSelection(data, event);
    }

    private updateSelection(data: EditorData, event?: MouseEvent): void {
        if (this.selectionStart) {
            this.updateSelectionDrag(data, event);
            return;
        }
        if (event?.type !== 'mousedown' || event.button !== 0 || !RenderEngineUtil.isMouseOverImage(data)) return;
        const rect = this.rectEngine.getEditableRectUnderMouse(data);
        if (rect?.onEdge) {
            store.dispatch(updateActiveLabelId(rect.id));
            this.editingShape = 'rect';
            this.rectEngine.update(data);
            return;
        }
        const polygonId = this.polygonEngine.getPolygonIdUnderMouse(data);
        if (polygonId && this.polygonEngine.isPolygonEdgeUnderMouse(data, polygonId)) {
            store.dispatch(updateActiveLabelId(polygonId));
            this.editingShape = 'polygon';
            this.polygonEngine.update(data);
            return;
        }
        store.dispatch(updateActiveLabelId(polygonId || rect?.id || null));
        this.selectionStart = {...data.mousePositionOnViewPortContent};
        this.selectionEnd = this.selectionStart;
    }

    private updateSelectionDrag(data: EditorData, event?: MouseEvent): void {
        if (event?.type === 'mousemove' && data.viewPortContentImageRect) {
            this.selectionEnd = RectUtil.snapPointToRect(data.mousePositionOnViewPortContent, data.viewPortContentImageRect);
            this.selectionDragging = Math.hypot(this.selectionEnd.x - this.selectionStart.x,
                this.selectionEnd.y - this.selectionStart.y) >= 4;
        } else if (event?.type === 'mouseup') {
            if (data.viewPortContentImageRect && Math.hypot(
                data.mousePositionOnViewPortContent.x - this.selectionStart.x,
                data.mousePositionOnViewPortContent.y - this.selectionStart.y) >= 4) {
                const end = RectUtil.snapPointToRect(data.mousePositionOnViewPortContent, data.viewPortContentImageRect);
                const bounds = this.rectBetween(this.selectionStart, end);
                const ids = this.getSelectableLabels(data)
                    .filter(label => this.rectsIntersect(bounds, label.bounds)).map(label => label.id);
                store.dispatch(updateActiveLabelId(ids[0] || null));
                store.dispatch(updateSelectedLabelIds(ids));
            }
            this.cancelSelectionDrag();
        }
    }

    private cancelSelectionDrag(): void {
        this.selectionStart = null;
        this.selectionEnd = null;
        this.selectionDragging = false;
    }

    private rectBetween(start: IPoint, end: IPoint): IRect {
        return {x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
            width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y)};
    }

    private rectsIntersect(a: IRect, b: IRect): boolean {
        return a.x <= b.x + b.width && b.x <= a.x + a.width &&
            a.y <= b.y + b.height && b.y <= a.y + a.height;
    }

    private boundsOfPoints(points: IPoint[]): IRect {
        const xs = points.map(point => point.x), ys = points.map(point => point.y);
        return {x: Math.min(...xs), y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys)};
    }

    private getSelectableLabels(data: EditorData): Array<{id: string; bounds: IRect}> {
        const image = EditorModel.playbackImageData || LabelsSelector.getActiveImageData();
        if (!image) return [];
        const ai = store.getState().ai.imageAIStates.get(image.id);
        const view = LabelsSelector.getActiveLabelViewType();
        const visible = (label: {isVisible: boolean; status: LabelStatus}) =>
            label.isVisible && label.status === LabelStatus.ACCEPTED;
        const toView = (point: IPoint) => RenderEngineUtil.transferPointFromImageToViewPortContent(point, data);
        const labels: Array<{id: string; bounds: IRect}> = [];
        if ((view === LabelType.ALL || view === LabelType.RECT) && ai?.aiLabelsVisible !== false) {
            image.labelRects.filter(rect => visible(rect) && !rect.isPrompt).forEach(rect => {
                const {x, y, width, height} = rect.rect;
                labels.push({id: rect.id, bounds: this.boundsOfPoints([
                    toView({x, y}), toView({x: x + width, y: y + height})])});
            });
        }
        if ((view === LabelType.ALL || view === LabelType.POLYGON) && ai?.segmentationLabelsVisible !== false) {
            image.labelPolygons.filter(polygon => visible(polygon) && polygon.vertices.length > 0)
                .forEach(polygon => labels.push({id: polygon.id,
                    bounds: this.boundsOfPoints(polygon.vertices.map(toView))}));
        }
        if ((view === LabelType.ALL || view === LabelType.POINT) && ai?.aiLabelsVisible !== false) {
            image.labelPoints.filter(visible).forEach(point => {
                const {x, y} = toView(point.point);
                labels.push({id: point.id, bounds: {x: x - 5, y: y - 5, width: 10, height: 10}});
            });
        }
        if ((view === LabelType.ALL || view === LabelType.LINE) && ai?.aiLabelsVisible !== false) {
            image.labelLines.filter(visible).forEach(line => labels.push({id: line.id,
                bounds: this.boundsOfPoints([toView(line.line.start), toView(line.line.end)])}));
        }
        return labels;
    }

    private cancelPoseDrag(): void {
        if (!this.draggingPosePointId) return;
        this.draggingPosePointId = null;
        EditorActions.setViewPortActionsDisabledStatus(false);
    }

    public startPosePointDrag(pointId: string, data: EditorData): void {
        const point = LabelsSelector.getActiveImageData()?.labelPoints.find(candidate =>
            candidate.id === pointId && candidate.poseGroupId && candidate.keypointIndex !== undefined &&
            candidate.isVisible && candidate.status === LabelStatus.ACCEPTED);
        if (!point || !data.mousePositionOnViewPortContent) return;
        const position = RenderEngineUtil.transferPointFromImageToViewPortContent(point.point, data);
        this.draggingPoseOffset = {
            x: position.x - data.mousePositionOnViewPortContent.x,
            y: position.y - data.mousePositionOnViewPortContent.y,
        };
        this.draggingPosePointId = pointId;
        store.dispatch(updateActiveLabelId(pointId));
        EditorActions.setViewPortActionsDisabledStatus(true);
    }

    public startPosePointDragFromLabel(pointId: string, clientX: number, clientY: number): void {
        const data = {
            ...EditorActions.getEditorData(),
            mousePositionOnViewPortContent: CanvasUtil.getMousePositionOnCanvasFromEvent(
                {clientX, clientY} as MouseEvent, this.canvas),
        };
        this.startPosePointDrag(pointId, data);
    }

    private getPoseDragPosition(data: EditorData): {x: number; y: number} {
        const mouse = data.mousePositionOnViewPortContent;
        return RectUtil.snapPointToRect({
            x: mouse.x + this.draggingPoseOffset.x,
            y: mouse.y + this.draggingPoseOffset.y,
        }, data.viewPortContentImageRect);
    }

    private getPosePointUnderMouse(data: EditorData): LabelPoint | null {
        if (!RenderEngineUtil.isMouseOverImage(data) || GeneralSelector.getImageDragModeStatus()) return null;
        const image = LabelsSelector.getActiveImageData();
        if (!image || store.getState().ai.imageAIStates.get(image.id)?.aiLabelsVisible === false) return null;
        const mouse = data.mousePositionOnViewPortContent;
        let closest: LabelPoint | null = null;
        let closestDistance = 9;
        image.labelPoints.forEach(point => {
            if (!point.poseGroupId || point.keypointIndex === undefined || !point.isVisible ||
                point.status !== LabelStatus.ACCEPTED) return;
            const position = RenderEngineUtil.transferPointFromImageToViewPortContent(point.point, data);
            const distance = Math.hypot(position.x - mouse.x, position.y - mouse.y);
            if (distance <= closestDistance) {
                closest = point;
                closestDistance = distance;
            }
        });
        return closest;
    }

    private updateEraser(data: EditorData): void {
        if (!data.event) return;
        const type = (data.event as MouseEvent).type;
        if (type === 'mousedown') {
            if ((data.event as MouseEvent).button !== 0 || !RenderEngineUtil.isMouseOverImage(data)) return;
            this.eraserStart = {...data.mousePositionOnViewPortContent};
            this.eraserDragging = false;
            return;
        }
        if (!this.eraserStart) return;
        if (type === 'mousemove') {
            this.dragEraser(data);
            return;
        }
        if (type === 'mouseup') this.finishEraser(data);
    }

    private dragEraser(data: EditorData): void {
        if (!this.eraserStart || !RenderEngineUtil.isMouseOverImage(data)) return;
        const distance = Math.hypot(data.mousePositionOnViewPortContent.x - this.eraserStart.x,
            data.mousePositionOnViewPortContent.y - this.eraserStart.y);
        if (!this.eraserDragging && distance >= 4) {
            this.eraserDragging = true;
            this.polygonEngine.eraseVerticesNearPointAll({
                ...data, mousePositionOnViewPortContent: this.eraserStart,
            }, this.BRUSH_RADIUS);
        }
        if (this.eraserDragging) this.polygonEngine.eraseVerticesNearPointAll(data, this.BRUSH_RADIUS);
    }

    private finishEraser(data: EditorData): void {
        if (!this.eraserStart) return;
        const wasDragging = this.eraserDragging;
        const start = this.eraserStart;
        this.eraserStart = null;
        this.eraserDragging = false;
        if (wasDragging || !RenderEngineUtil.isMouseOverImage(data) ||
            Math.hypot(data.mousePositionOnViewPortContent.x - start.x,
                data.mousePositionOnViewPortContent.y - start.y) >= 4) return;
        const imageData = EditorModel.playbackImageData || LabelsSelector.getActiveImageData();
        if (!imageData || this.rectEngine.eraserClick(data)) return;
        const polygonId = this.polygonEngine.getPolygonIdUnderMouse(data);
        if (polygonId) {
            LabelActions.deletePolygonLabelById(imageData.id, polygonId);
            EditorActions.fullRender();
        }
    }

    protected mouseDownHandler(data: EditorData): void { this.update(data); }
    protected mouseMoveHandler(data: EditorData): void { this.update(data); }
    protected mouseUpHandler(data: EditorData): void { this.update(data); }

    public render(data: EditorData): void {
        const isSmart = GeneralSelector.getSmartAnnotationActiveStatus();
        const isTracking = GeneralSelector.getTrackingMode();
        const isEraser = !isSmart && GeneralSelector.getEraserMode();
        // 橡皮擦关闭时重置拖拽状态
        if (!isEraser) {
            this.eraserStart = null;
            this.eraserDragging = false;
        }

        this.renderLabels(data, isSmart, isTracking, isEraser);
        if (!isSmart && !isTracking && !isEraser) this.drawSelection(data);

        // 拖动时显示局部擦除范围。
        if (isEraser && this.eraserDragging) {
            this.polygonEngine.drawFineEraserBrush(data, this.BRUSH_RADIUS);
        }

        this.updateAllCursor(data, isSmart, isEraser);
    }

    private drawSelection(data: EditorData): void {
        const ctx = this.canvas.getContext('2d');
        if (!ctx) return;
        const selected = new Set(store.getState().labels.selectedLabelIds || []);
        ctx.save();
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        if (selected.size) {
            ctx.strokeStyle = '#00c8ff';
            this.getSelectableLabels(data).filter(label => selected.has(label.id)).forEach(({bounds}) =>
                ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height));
        }
        if (this.selectionDragging && this.selectionStart && this.selectionEnd) {
            const bounds = this.rectBetween(this.selectionStart, this.selectionEnd);
            ctx.strokeStyle = '#ffffff';
            ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        }
        ctx.restore();
    }


    private renderLabels(data: EditorData, isSmart: boolean, isTracking: boolean, isEraser: boolean): void {
        // 按 viewType 过滤：检测标签只画矩形，分割标签只画多边形，查看全部都画
        // 智能标注 / 橡皮擦 / 检索模式下强制显示全部，避免侧栏 tab 过滤导致标签"消失"
        const forceAll = isSmart || isEraser || isTracking;
        const viewType = LabelsSelector.getActiveLabelViewType();
        this.drawRectLabels(data, isSmart, isTracking, forceAll, viewType);
        this.drawPolygonLabels(data, forceAll, viewType);
        this.drawPointAndLineLabels(data, isSmart, forceAll, viewType);
        this.drawPoseForView(data, forceAll, viewType);
    }

    private drawRectLabels(data: EditorData, isSmart: boolean, isTracking: boolean,
        forceAll: boolean, viewType: LabelType): void {
        if (forceAll || viewType === LabelType.ALL || viewType === LabelType.RECT) {
            if (isSmart) {
                // 智能标注：完整 rectEngine.render（带 cursor 逻辑 + in-progress 矩形）
                this.rectEngine.render(data);
            } else if (isTracking) {
                // 目标跟踪：绘制已存在矩形 + 在建 bbox，跳过 cursor dispatch 避免无限渲染循环
                this.rectEngine.drawRectsAndInProgress(data);
            } else {
                // 非劫持 ALL 视图：纯绘制 rect，不 dispatch cursor
                this.rectEngine.drawExistingRects(data);
            }
        }
    }

    private drawPolygonLabels(data: EditorData, forceAll: boolean, viewType: LabelType): void {
        // 绘制多边形和当前顶点编辑预览，不触发光标状态更新。
        if ((forceAll || viewType === LabelType.ALL || viewType === LabelType.POLYGON) &&
            (EditorModel.playbackImageData || LabelsSelector.getActiveImageData())) {
            this.polygonEngine.drawExistingLabelsAndActiveEdit(data);
        }
    }

    private drawPointAndLineLabels(data: EditorData, isSmart: boolean,
        forceAll: boolean, viewType: LabelType): void {
        // 普通点不属于 Pose 骨架，也需要在“查看全部”里显示名称。
        if ((forceAll || viewType === LabelType.ALL || viewType === LabelType.POINT) &&
            !(isSmart && viewType === LabelType.ALL)) {
            this.pointEngine.drawExistingLabels(data);
        }

        if (forceAll || viewType === LabelType.ALL || viewType === LabelType.LINE) {
            this.lineEngine.drawExistingLabels(data);
        }

    }

    private drawPoseForView(data: EditorData, forceAll: boolean, viewType: LabelType): void {
        if (!forceAll && viewType !== LabelType.ALL && viewType !== LabelType.POINT) return;
        const image = EditorModel.playbackImageData || LabelsSelector.getActiveImageData();
        if (image) this.drawPose(image, data);
    }

    private drawPose(image: ImageData, data: EditorData): void {
        if (store.getState().ai.imageAIStates.get(image.id)?.aiLabelsVisible === false) return;
        const groups = new Map<string, Map<number, LabelPoint>>();
        image.labelPoints.forEach(point => {
            if (!point.poseGroupId || point.keypointIndex === undefined || !point.isVisible ||
                point.status !== LabelStatus.ACCEPTED) return;
            if (!groups.has(point.poseGroupId)) groups.set(point.poseGroupId, new Map());
            const preview = point.id === this.draggingPosePointId && data.viewPortContentImageRect
                ? {...point, point: RenderEngineUtil.transferPointFromViewPortContentToImage(
                    this.getPoseDragPosition(data), data)}
                : point;
            groups.get(point.poseGroupId)?.set(point.keypointIndex, preview);
        });
        const skeletonColor = GeneralSelector.getEnablePerClassColorationStatus() ? '#00e691' : '#ffffff';
        groups.forEach(points => {
            COCO_SKELETON_EDGES.forEach(([from, to]) => {
                const first = points.get(from), second = points.get(to);
                if (!first || !second) return;
                DrawUtil.drawLine(this.canvas,
                    RenderEngineUtil.transferPointFromImageToViewPortContent(first.point, data),
                    RenderEngineUtil.transferPointFromImageToViewPortContent(second.point, data),
                    skeletonColor, 2);
            });
            points.forEach(point => PosePointRenderUtil.draw(this.canvas, point, data));
        });
    }

    private updateAllCursor(data: EditorData, isSmart: boolean, isEraser: boolean): void {
        // 橡皮擦模式统一使用橡皮擦光标。
        if (isEraser && !!this.canvas && !!data.mousePositionOnViewPortContent && RenderEngineUtil.isMouseOverCanvas(data)) {
            const target = CustomCursorStyle.ERASER;
            const current = GeneralSelector.getCustomCursorStyle();
            if (current !== target) {
                store.dispatch(updateCustomCursorStyle(target));
            }
            return;
        }

        // 可编辑的锚点提示移动，其余区域保持十字点光标和坐标。
        if (!isSmart && !isEraser && this.canvas &&
            data.mousePositionOnViewPortContent && RenderEngineUtil.isMouseOverCanvas(data)) {
            this.updateEditCursor(data);
        }
    }

    private updateEditCursor(data: EditorData): void {
        const current = GeneralSelector.getCustomCursorStyle();
        const target = this.draggingPosePointId || this.getPosePointUnderMouse(data) ||
            this.rectEngine.getEditableRectUnderMouse(data)?.onEdge ||
            this.polygonEngine.isPolygonEdgeUnderMouse(data)
            ? CustomCursorStyle.MOVE : CustomCursorStyle.DEFAULT;
        if (current !== target) {
            store.dispatch(updateCustomCursorStyle(target));
        }
        this.canvas.style.cursor = 'none';
    }

    public isInProgress(): boolean {
        return this.selectionDragging || this.rectEngine.isInProgress() ||
               this.pointEngine.isInProgress() ||
               this.lineEngine.isInProgress();
    }
}
