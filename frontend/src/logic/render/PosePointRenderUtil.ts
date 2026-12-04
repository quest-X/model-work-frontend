import {EditorData} from '../../data/EditorData';
import {COCO_KEYPOINT_NAMES} from '../../data/Pose';
import {LabelPoint} from '../../store/labels/types';
import {LabelsSelector} from '../../store/selectors/LabelsSelector';
import {DrawUtil} from '../../utils/DrawUtil';
import {RenderEngineUtil} from '../../utils/RenderEngineUtil';

export class PosePointRenderUtil {
    public static draw(canvas: HTMLCanvasElement, labelPoint: LabelPoint, data: EditorData): void {
        const point = RenderEngineUtil.transferPointFromImageToViewPortContent(labelPoint.point, data);
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        const color = label?.color || '#00e691';
        const keypointIndex = labelPoint.keypointIndex;
        const name = label?.name || (keypointIndex === undefined ? '' : COCO_KEYPOINT_NAMES[keypointIndex] || `keypoint_${keypointIndex}`);
        DrawUtil.drawCircleWithFill(canvas, point, 3.5, color);
        if (!name) return;

        // Place the two body sides on opposite sides of each joint to separate nearby names.
        const fontSize = 10;
        const width = Array.from(name).reduce((sum, char) => sum + (char.charCodeAt(0) > 0xff ? fontSize : fontSize * .6), 0) + 8;
        const height = 14;
        const leftSide = keypointIndex !== undefined && keypointIndex % 2 === 1;
        const preferredX = leftSide ? point.x - width - 7 : point.x + 7;
        const preferredY = leftSide ? point.y - height - 5 : point.y + 5;
        const canvasWidth = data.viewPortContentSize?.width || canvas.width;
        const canvasHeight = data.viewPortContentSize?.height || canvas.height;
        const x = Math.max(2, Math.min(preferredX, canvasWidth - width - 2));
        const y = Math.max(2, Math.min(preferredY, canvasHeight - height - 2));
        DrawUtil.drawRectWithFill(canvas, {x, y, width, height}, 'rgba(0, 0, 0, 0.78)');
        DrawUtil.drawText(canvas, name, fontSize, {x: x + 4, y: y + height / 2}, '#ffffff', false, 'left');
    }
}
