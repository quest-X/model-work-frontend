import {LabelsSelector} from '../../store/selectors/LabelsSelector';
import {ImageData, LabelLine, LabelName, LabelPoint, LabelPolygon, LabelRect} from '../../store/labels/types';
import {filter} from 'lodash';
import {store} from '../../index';
import {updateActiveLabelId, updateImageData, updateImageDataById, updateSelectedLabelIds} from '../../store/labels/actionCreators';
import {LabelType} from '../../data/enums/LabelType';
import {LabelUtil} from '../../utils/LabelUtil';
import {removeSegmentationResultsByClassNames} from '../../store/ai/actionCreators';
import {EditorModel} from '../../staticModels/EditorModel';
import {EditorActions} from './EditorActions';

export class LabelActions {
    public static deleteLabelsFromSelectedMedia(previewImageId?: string): void {
        const {labels, video, ai} = store.getState();
        const clearedCaches = new Map<string, null>();
        let clearLatest = false;
        let changed = false;
        const updated = labels.imagesData.map(image => {
            if (!image.isSelected || image.isDeletedFrame) return image;
            const cached = ai.imageSegmentationResults.get(image.id);
            if (cached?.length) {
                clearedCaches.set(image.id, null);
                if (cached === ai.segmentationResults) clearLatest = true;
            }
            if (!(image.labelRects.length || image.labelPoints.length || image.labelLines.length ||
                image.labelPolygons.length || image.labelNameIds.length || image.depthEstimate ||
                image.digitClassification || cached?.length || image.id === previewImageId)) return image;

            changed = true;
            return {...image, labelRects: [], labelPoints: [], labelLines: [], labelPolygons: [], labelNameIds: [],
                depthEstimate: undefined, digitClassification: undefined,
                annotationClearRevision: (image.annotationClearRevision ?? 0) + 1};
        });
        if (!changed) return;

        store.dispatch(updateImageData(updated, true, clearedCaches.size
            ? {byImage: clearedCaches, latest: clearLatest ? [] : undefined} : undefined));
        store.dispatch(updateSelectedLabelIds([]));
        store.dispatch(updateActiveLabelId(null));
        if (video.isVideoMode) EditorModel.refreshVideoAnnotations(store.getState().labels.imagesData);
        EditorActions.fullRender();
    }

    public static deleteSelectedLabels(): void {
        const state = store.getState().labels;
        const image = state.imagesData[state.activeImageIndex];
        if (!image) return;
        const ids = new Set([...state.selectedLabelIds, ...(state.activeLabelId ? [state.activeLabelId] : [])]);
        if (!ids.size) return;
        const poseGroups = new Set(image.labelRects.filter(rect => ids.has(rect.id) && rect.poseGroupId)
            .map(rect => rect.poseGroupId));
        const updated = {...image,
            labelRects: image.labelRects.filter(label => !ids.has(label.id)),
            labelPoints: image.labelPoints.filter(label => !ids.has(label.id) &&
                (!label.poseGroupId || !poseGroups.has(label.poseGroupId))),
            labelPolygons: image.labelPolygons.filter(label => !ids.has(label.id)),
            labelLines: image.labelLines.filter(label => !ids.has(label.id))};
        store.dispatch(updateImageDataById(image.id, updated));
        store.dispatch(updateSelectedLabelIds([]));
        store.dispatch(updateActiveLabelId(null));
        if (EditorModel.playbackImageData?.id === image.id) {
            EditorModel.playbackImageData = updated;
            EditorModel.latestImagesData = store.getState().labels.imagesData;
        }
    }

    public static deleteActiveLabel() {
        const activeImageData: ImageData = LabelsSelector.getActiveImageData();
        const activeLabelId: string = LabelsSelector.getActiveLabelId();
        LabelActions.deleteImageLabelById(activeImageData.id, activeLabelId);
    }

    public static deleteImageLabelById(imageId: string, labelId: string) {
        const labelType = LabelsSelector.getActiveLabelType();
        switch (labelType) {
            case LabelType.POINT:
                LabelActions.deletePointLabelById(imageId, labelId);
                break;
            case LabelType.RECT:
                LabelActions.deleteRectLabelById(imageId, labelId);
                break;
            case LabelType.POLYGON:
                LabelActions.deletePolygonLabelById(imageId, labelId);
                break;
            case LabelType.LINE:
                LabelActions.deleteLineLabelById(imageId, labelId);
                break;
            case LabelType.ALL: {
                // ALL 视图（智能标注/橡皮擦等）：按 labelId 在各类型中查找并删除
                const imageData = LabelsSelector.getImageDataById(imageId);
                if (!imageData) break;
                if (imageData.labelRects?.some(r => r.id === labelId)) {
                    LabelActions.deleteRectLabelById(imageId, labelId);
                } else if (imageData.labelPolygons?.some(p => p.id === labelId)) {
                    LabelActions.deletePolygonLabelById(imageId, labelId);
                } else if (imageData.labelPoints?.some(p => p.id === labelId)) {
                    LabelActions.deletePointLabelById(imageId, labelId);
                } else if (imageData.labelLines?.some(l => l.id === labelId)) {
                    LabelActions.deleteLineLabelById(imageId, labelId);
                }
                break;
            }
        }
    }

    public static deleteRectLabelById(imageId: string, labelRectId: string) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const poseGroupId = imageData.labelRects.find(rect => rect.id === labelRectId)?.poseGroupId;
        const newImageData = {
            ...imageData,
            labelRects: filter(imageData.labelRects, (currentLabel: LabelRect) => {
                return currentLabel.id !== labelRectId;
            }),
            labelPoints: poseGroupId
                ? imageData.labelPoints.filter(point => point.poseGroupId !== poseGroupId)
                : imageData.labelPoints,
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
        if (EditorModel.playbackImageData?.id === imageId) {
            EditorModel.playbackImageData = newImageData;
            EditorModel.latestImagesData = store.getState().labels.imagesData;
        }
    }

    public static deletePointLabelById(imageId: string, labelPointId: string) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const newImageData = {
            ...imageData,
            labelPoints: filter(imageData.labelPoints, (currentLabel: LabelPoint) => {
                return currentLabel.id !== labelPointId;
            })
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
    }

    public static deleteLineLabelById(imageId: string, labelLineId: string) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const newImageData = {
            ...imageData,
            labelLines: filter(imageData.labelLines, (currentLabel: LabelLine) => {
                return currentLabel.id !== labelLineId;
            })
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
    }

    public static deletePolygonLabelById(imageId: string, labelPolygonId: string) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const newImageData = {
            ...imageData,
            labelPolygons: filter(imageData.labelPolygons, (currentLabel: LabelPolygon) => {
                return currentLabel.id !== labelPolygonId;
            })
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
    }

    /**
     * 删除多边形中指定索引的顶点。
     * 若删除后顶点数 < 3，直接删除整个多边形。
     */
    public static deletePolygonVertexByIndex(imageId: string, polygonId: string, vertexIndex: number) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const polygon = imageData.labelPolygons.find(p => p.id === polygonId);
        if (!polygon) return;
        if (polygon.vertices.length <= 3) {
            LabelActions.deletePolygonLabelById(imageId, polygonId);
            return;
        }
        const newVertices = polygon.vertices.filter((_, i) => i !== vertexIndex);
        const newImageData = {
            ...imageData,
            labelPolygons: imageData.labelPolygons.map(p =>
                p.id === polygonId ? { ...p, vertices: newVertices } : p
            )
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
    }

    public static toggleLabelVisibilityById(imageId: string, labelId: string) {
        const imageData: ImageData = LabelsSelector.getImageDataById(imageId);
        const newImageData = {
            ...imageData,
            labelPoints: imageData.labelPoints.map((labelPoint: LabelPoint) => {
                return labelPoint.id === labelId ? LabelUtil.toggleAnnotationVisibility(labelPoint) : labelPoint
            }),
            labelRects: imageData.labelRects.map((labelRect: LabelRect) => {
                return labelRect.id === labelId ? LabelUtil.toggleAnnotationVisibility(labelRect) : labelRect
            }),
            labelPolygons: imageData.labelPolygons.map((labelPolygon: LabelPolygon) => {
                return labelPolygon.id === labelId ? LabelUtil.toggleAnnotationVisibility(labelPolygon) : labelPolygon
            }),
            labelLines: imageData.labelLines.map((labelLine: LabelLine) => {
                return labelLine.id === labelId ? LabelUtil.toggleAnnotationVisibility(labelLine) : labelLine
            }),
        };
        store.dispatch(updateImageDataById(imageData.id, newImageData));
    }

    public static removeLabelNames(labelNamesIds: string[]) {
        const removedLabelIds = new Set(labelNamesIds);
        const removedLabelNames = LabelsSelector.getLabelNames()
            .filter((labelName: LabelName) => removedLabelIds.has(labelName.id))
            .map((labelName: LabelName) => labelName.name);
        const imagesData: ImageData[] = LabelsSelector.getImagesData();
        const newImagesData: ImageData[] = imagesData.map((imageData: ImageData) => {
            return LabelActions.removeLabelNamesFromImageData(imageData, removedLabelIds);
        });
        store.dispatch(updateImageData(newImagesData));
        store.dispatch(removeSegmentationResultsByClassNames(removedLabelNames, imagesData.map(image => image.id)));
    }

    private static removeLabelNamesFromImageData(
        imageData: ImageData,
        removedLabelIds: ReadonlySet<string>
    ): ImageData {
        return {
            ...imageData,
            labelRects: imageData.labelRects.filter(
                (labelRect: LabelRect) => !labelRect.labelId || !removedLabelIds.has(labelRect.labelId)
            ),
            labelPoints: imageData.labelPoints.filter(
                (labelPoint: LabelPoint) => !labelPoint.labelId || !removedLabelIds.has(labelPoint.labelId)
            ),
            labelPolygons: imageData.labelPolygons.filter(
                (labelPolygon: LabelPolygon) => !labelPolygon.labelId || !removedLabelIds.has(labelPolygon.labelId)
            ),
            labelLines: imageData.labelLines.filter(
                (labelLine: LabelLine) => !labelLine.labelId || !removedLabelIds.has(labelLine.labelId)
            ),
            labelNameIds: imageData.labelNameIds.filter((labelNameId: string) => {
                return !removedLabelIds.has(labelNameId)
            })
        }
    }

    public static labelExistsInLabelNames(label: string): boolean {
        const labelNames: LabelName[] = LabelsSelector.getLabelNames();
        return labelNames
            .map((labelName: LabelName) => labelName.name)
            .includes(label)
    }
}
