import {EditorData} from '../../data/EditorData';
import {COCO_KEYPOINT_NAMES} from '../../data/Pose';
import {IRect} from '../../interfaces/IRect';
import {LabelPoint} from '../../store/labels/types';
import {LabelsSelector} from '../../store/selectors/LabelsSelector';
import {DrawUtil} from '../../utils/DrawUtil';
import {RenderEngineUtil} from '../../utils/RenderEngineUtil';

export class PosePointRenderUtil {
    public static getLabelText(labelPoint: LabelPoint): string {
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        const keypointIndex = labelPoint.keypointIndex;
        return label?.name || (keypointIndex === undefined ? '' : COCO_KEYPOINT_NAMES[keypointIndex] || `keypoint_${keypointIndex}`);
    }

    public static getLabelBounds(canvas: HTMLCanvasElement, labelPoint: LabelPoint, data: EditorData): IRect | null {
        const name = this.getLabelText(labelPoint);
        if (!name) return null;
        const point = RenderEngineUtil.transferPointFromImageToViewPortContent(labelPoint.point, data);
        const keypointIndex = labelPoint.keypointIndex;
        const fontSize = 10;
        const width = Array.from(name).reduce((sum, char) => sum + (char.charCodeAt(0) > 0xff ? fontSize : fontSize * .6), 0) + 8;
        const height = 14;
        const leftSide = keypointIndex !== undefined && keypointIndex % 2 === 1;
        const preferredX = leftSide ? point.x - width - 7 : point.x + 7;
        const preferredY = leftSide ? point.y - height - 5 : point.y + 5;
        const canvasWidth = data.viewPortContentSize?.width || canvas.width;
        const canvasHeight = data.viewPortContentSize?.height || canvas.height;
        return {
            x: Math.max(2, Math.min(preferredX, canvasWidth - width - 2)),
            y: Math.max(2, Math.min(preferredY, canvasHeight - height - 2)),
            width,
            height,
        };
    }

    public static draw(canvas: HTMLCanvasElement, labelPoint: LabelPoint, data: EditorData): void {
        const point = RenderEngineUtil.transferPointFromImageToViewPortContent(labelPoint.point, data);
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        const color = label?.color || '#00e691';
        const name = this.getLabelText(labelPoint);
        DrawUtil.drawCircleWithFill(canvas, point, 3.5, color);
        const bounds = this.getLabelBounds(canvas, labelPoint, data);
        if (!bounds) return;
        DrawUtil.drawRectWithFill(canvas, bounds, 'rgba(0, 0, 0, 0.78)');
        DrawUtil.drawText(canvas, name, 10, {x: bounds.x + 4, y: bounds.y + bounds.height / 2}, '#ffffff', false, 'left');
    }
}
