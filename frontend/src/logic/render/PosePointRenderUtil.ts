import {EditorData} from '../../data/EditorData';
import {COCO_KEYPOINT_NAMES} from '../../data/Pose';
import {IRect} from '../../interfaces/IRect';
import {LabelPoint} from '../../store/labels/types';
import {LabelsSelector} from '../../store/selectors/LabelsSelector';
import {GeneralSelector} from '../../store/selectors/GeneralSelector';
import {DrawUtil} from '../../utils/DrawUtil';
import {RenderEngineUtil} from '../../utils/RenderEngineUtil';
import {Language, LanguageConfig} from '../../data/LanguageConfig';
import {store} from '../../index';

export class PosePointRenderUtil {
    public static getLabelText(labelPoint: LabelPoint): string {
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        const keypointIndex = labelPoint.keypointIndex;
        if (keypointIndex !== undefined) {
            return label?.name || COCO_KEYPOINT_NAMES[keypointIndex] || `keypoint_${keypointIndex}`;
        }
        return label?.name || labelPoint.suggestedLabel ||
            LanguageConfig[store.getState().general?.language || Language.CHINESE].selectLabel;
    }

    public static getLabelBounds(labelPoint: LabelPoint, data: EditorData): IRect | null {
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
        const canvasWidth = data.viewPortContentSize.width;
        const canvasHeight = data.viewPortContentSize.height;
        return {
            x: Math.max(2, Math.min(preferredX, canvasWidth - width - 2)),
            y: Math.max(2, Math.min(preferredY, canvasHeight - height - 2)),
            width,
            height,
        };
    }

    public static draw(canvas: HTMLCanvasElement, labelPoint: LabelPoint, data: EditorData): void {
        const point = RenderEngineUtil.transferPointFromImageToViewPortContent(labelPoint.point, data);
        DrawUtil.drawCircleWithFill(canvas, point, 3.5, this.getLabelColor(labelPoint));
        this.drawLabel(canvas, labelPoint, data);
    }

    public static drawLabel(canvas: HTMLCanvasElement, labelPoint: LabelPoint, data: EditorData): void {
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        const color = GeneralSelector.getEnablePerClassColorationStatus() && label?.color
            ? label.color : '#ffffff';
        const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
        const brightness = hex ? (parseInt(hex.slice(0, 2), 16) * 299 +
            parseInt(hex.slice(2, 4), 16) * 587 + parseInt(hex.slice(4, 6), 16) * 114) / 1000 : 255;
        const textColor = brightness >= 150 ? '#000000' : '#ffffff';
        const name = this.getLabelText(labelPoint);
        const bounds = this.getLabelBounds(labelPoint, data);
        if (!bounds) return;
        DrawUtil.drawRectWithFill(canvas, bounds, color);
        DrawUtil.drawText(canvas, name, 10, {x: bounds.x + 4, y: bounds.y + bounds.height / 2}, textColor, false, 'left');
    }

    private static getLabelColor(labelPoint: LabelPoint): string {
        const label = labelPoint.labelId ? LabelsSelector.getLabelNameById(labelPoint.labelId) : undefined;
        return GeneralSelector.getEnablePerClassColorationStatus() && label?.color ? label.color : '#ffffff';
    }
}
