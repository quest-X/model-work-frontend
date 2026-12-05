import {IPoint} from '../../interfaces/IPoint';
import {IRect} from '../../interfaces/IRect';
import {LabelName, LabelPolygon} from '../../store/labels/types';
import {Language, LanguageConfig} from '../../data/LanguageConfig';
import {isObbResultMetadata} from '../../store/ai/types';

export class PolygonLabelRenderUtil {
    public static getLabelName(polygon: LabelPolygon, names: LabelName[], language: Language = Language.CHINESE): string {
        const assigned = names.find(name => name.id === polygon.labelId);
        return assigned?.name || polygon.suggestedLabel || LanguageConfig[language].selectLabel;
    }

    public static getLabelText(polygon: LabelPolygon, names: LabelName[], language?: Language): string {
        const name = this.getLabelName(polygon, names, language);
        const confidence = polygon.confidence;
        return polygon.isCreatedByAI && isObbResultMetadata(polygon.extra?.obb) &&
            Number.isFinite(confidence) && confidence >= 0 && confidence <= 1
            ? `${name} ${(confidence * 100).toFixed(1)}%` : name;
    }

    public static getLabelBounds(points: IPoint[], text: string): IRect | null {
        if (!points.length || !text) return null;
        const center = points.reduce((sum, point) => ({x: sum.x + point.x, y: sum.y + point.y}), {x: 0, y: 0});
        const width = text.length * 12 * .6 + 8;
        return {
            x: center.x / points.length - width / 2,
            y: center.y / points.length - 8,
            width,
            height: 16,
        };
    }
}
