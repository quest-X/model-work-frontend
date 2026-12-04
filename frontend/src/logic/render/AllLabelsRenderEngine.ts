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
import {PosePointRenderUtil} from './PosePointRenderUtil';
import {updateActiveLabelId, updateImageDataById} from '../../store/labels/actionCreators';
import {RectUtil} from '../../utils/RectUtil';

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
            this.rectEngine.update(data);
            return;
        }

        // 目标跟踪模式：同样路由到 rectEngine，让它的 mouseUpHandler 劫持 bbox 打开 popup
        if (GeneralSelector.getTrackingMode()) {
            this.cancelPoseDrag();
            this.rectEngine.update(data);
            return;
        }

        // 橡皮擦模式
        if (GeneralSelector.getEraserMode()) {
            this.cancelPoseDrag();
            this.updateEraser(data);
            return;
        }

        // 姿态点优先于画布平移；空白处仍可拖动画布。
        const event = data.event as MouseEvent | undefined;
        if (event?.type === 'mousedown' && event.button === 0) {
            const point = this.getPosePointUnderMouse(data);
            if (point) {
                this.draggingPosePointId = point.id;
                store.dispatch(updateActiveLabelId(point.id));
                EditorActions.setViewPortActionsDisabledStatus(true);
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
                    const snapped = RectUtil.snapPointToRect(data.mousePositionOnViewPortContent, data.viewPortContentImageRect);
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

        if (EditorModel.viewPortHelper) {
            EditorModel.viewPortHelper.update(data);
        }
    }

    private cancelPoseDrag(): void {
        if (!this.draggingPosePointId) return;
        this.draggingPosePointId = null;
        EditorActions.setViewPortActionsDisabledStatus(false);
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

        // 拖动时显示局部擦除范围。
        if (isEraser && this.eraserDragging) {
            this.polygonEngine.drawFineEraserBrush(data, this.BRUSH_RADIUS);
        }

        this.updateAllCursor(data, isSmart, isEraser);
    }


    private renderLabels(data: EditorData, isSmart: boolean, isTracking: boolean, isEraser: boolean): void {
        // 按 viewType 过滤：检测标签只画矩形，分割标签只画多边形，查看全部都画
        // 智能标注 / 橡皮擦 / 检索模式下强制显示全部，避免侧栏 tab 过滤导致标签"消失"
        const forceAll = isSmart || isEraser || isTracking;
        const viewType = LabelsSelector.getActiveLabelViewType();
        const showRects = forceAll || viewType === LabelType.ALL || viewType === LabelType.RECT;
        const showPolygons = forceAll || viewType === LabelType.ALL || viewType === LabelType.POLYGON;

        if (showRects) {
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

        // 只读绘制多边形（不 dispatch 任何 action），保证 SAM / 全图分割结果在 ALL 视图下可见
        if (showPolygons && (EditorModel.playbackImageData || LabelsSelector.getActiveImageData())) {
            this.polygonEngine.drawExistingLabels(data);
        }

        this.drawPoseForView(data, forceAll, viewType);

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
                    RectUtil.snapPointToRect(data.mousePositionOnViewPortContent, data.viewPortContentImageRect), data)}
                : point;
            groups.get(point.poseGroupId)?.set(point.keypointIndex, preview);
        });
        groups.forEach(points => {
            COCO_SKELETON_EDGES.forEach(([from, to]) => {
                const first = points.get(from), second = points.get(to);
                if (!first || !second) return;
                DrawUtil.drawLine(this.canvas,
                    RenderEngineUtil.transferPointFromImageToViewPortContent(first.point, data),
                    RenderEngineUtil.transferPointFromImageToViewPortContent(second.point, data),
                    '#00e691', 2);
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

        // 悬停在姿态点上提示拖动；空白处提示画布平移。
        if (!isSmart && !isEraser && this.canvas &&
            data.mousePositionOnViewPortContent && RenderEngineUtil.isMouseOverCanvas(data)) {
            this.updatePoseOrPanCursor(data);
        }
    }

    private updatePoseOrPanCursor(data: EditorData): void {
        const current = GeneralSelector.getCustomCursorStyle();
        const target = this.draggingPosePointId || this.getPosePointUnderMouse(data)
            ? CustomCursorStyle.MOVE : CustomCursorStyle.GRAB;
        if (current !== target && !(target === CustomCursorStyle.GRAB && current === CustomCursorStyle.GRABBING)) {
            store.dispatch(updateCustomCursorStyle(target));
        }
        this.canvas.style.cursor = 'none';
    }

    public isInProgress(): boolean {
        return this.rectEngine.isInProgress() ||
               this.pointEngine.isInProgress() ||
               this.lineEngine.isInProgress();
    }
}
