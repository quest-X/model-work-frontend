import { LabelsSelector } from "../../store/selectors/LabelsSelector";
import { store } from "../../index";
import {
  deleteSelectedImages,
  updateActiveImageIndex,
  updateActiveLabelId,
  updateActiveLabelNameId,
  updateImageDataById,
  updateSelectedLabelIds,
} from "../../store/labels/actionCreators";
import {updateVideoPlayingStatus} from "../../store/video/actionCreators";
import { ViewPortActions } from "./ViewPortActions";
import { EditorModel } from "../../staticModels/EditorModel";
import { LabelType } from "../../data/enums/LabelType";
import {
  ImageData,
  LabelLine,
  LabelPoint,
  LabelPolygon,
  LabelRect,
} from "../../store/labels/types";
import { LabelStatus } from "../../data/enums/LabelStatus";
import { remove } from "lodash";

export class ImageActions {
  public static deleteSelectedMedia(imageId?: string): void {
    const {labels, video} = store.getState();
    if (!labels.imagesData.some(image => !image.isDeletedFrame &&
      (imageId === undefined ? image.isSelected : image.id === imageId))) return;

    if (video.isVideoMode && video.activeVideo?.isPlaying) {
      EditorModel.videoElement?.pause();
      store.dispatch(updateVideoPlayingStatus(video.activeVideo.id, false));
    }
    store.dispatch(deleteSelectedImages(video.isVideoMode, imageId));
    store.dispatch(updateActiveLabelId(null));
    store.dispatch(updateSelectedLabelIds([]));
    if (video.isVideoMode) {
      EditorModel.refreshVideoAnnotations(store.getState().labels.imagesData);
      window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {detail: null}));
    }
  }

  public static goToPreviousImage(): void {
    const currentImageIndex: number = LabelsSelector.getActiveImageIndex();
    ImageActions.goToImageByIndex(currentImageIndex - 1);
  }

  public static goToNextImage(): void {
    const currentImageIndex: number = LabelsSelector.getActiveImageIndex();
    ImageActions.goToImageByIndex(currentImageIndex + 1);
  }

  public static goToImageByIndex(index: number): void {
    if (EditorModel.viewPortActionsDisabled) return;

    const images = LabelsSelector.getImagesData();
    const direction = index < LabelsSelector.getActiveImageIndex() ? -1 : 1;
    while (images[index]?.isDeletedFrame) index += direction;

    if (index < 0 || index > images.length - 1) {
      return;
    } else {
      ViewPortActions.setZoom(1);
      store.dispatch(updateActiveImageIndex(index));
      store.dispatch(updateActiveLabelId(null));
    }
  }

  public static setActiveLabelOnActiveImage(labelIndex: number): void {
    const labelNames = LabelsSelector.getLabelNames();
    if (labelNames.length < labelIndex + 1) {
      return;
    }

    const imageData: ImageData = LabelsSelector.getActiveImageData();
    store.dispatch(
      updateImageDataById(
        imageData.id,
        ImageActions.mapNewImageData(imageData, labelIndex)
      )
    );
    store.dispatch(updateActiveLabelNameId(labelNames[labelIndex].id));
  }

  private static mapNewImageData(
    imageData: ImageData,
    labelIndex: number
  ): ImageData {
    const labelType: LabelType = LabelsSelector.getActiveLabelType();
    const labelNames = LabelsSelector.getLabelNames();
    const newImageData: ImageData = {
      ...imageData,
    };
    switch (labelType) {
      case LabelType.POINT: {
        const point = LabelsSelector.getActivePointLabel();
        newImageData.labelPoints = imageData.labelPoints.map(
          (labelPoint: LabelPoint) => {
            if (labelPoint.id === point.id) {
              return {
                ...labelPoint,
                labelId: labelNames[labelIndex].id,
                status: LabelStatus.ACCEPTED,
              };
            }
            return labelPoint;
          }
        );
        store.dispatch(updateActiveLabelId(point.id));
        break;
      }
      case LabelType.LINE: {
        const line = LabelsSelector.getActiveLineLabel();
        newImageData.labelLines = imageData.labelLines.map(
          (labelLine: LabelLine) => {
            if (labelLine.id === line.id) {
              return {
                ...labelLine,
                labelId: labelNames[labelIndex].id,
                status: LabelStatus.ACCEPTED,
              };
            }
            return labelLine;
          }
        );
        store.dispatch(updateActiveLabelId(line.id));
        break;
      }
      case LabelType.RECT: {
        const rect = LabelsSelector.getActiveRectLabel();
        newImageData.labelRects = imageData.labelRects.map(
          (labelRectangle: LabelRect) => {
            if (labelRectangle.id === rect.id) {
              return {
                ...labelRectangle,
                labelId: labelNames[labelIndex].id,
                status: LabelStatus.ACCEPTED,
              };
            }
            return labelRectangle;
          }
        );
        store.dispatch(updateActiveLabelId(rect.id));
        break;
      }
      case LabelType.POLYGON: {
        const polygon = LabelsSelector.getActivePolygonLabel();
        newImageData.labelPolygons = imageData.labelPolygons.map(
          (labelPolygon: LabelPolygon) => {
            if (labelPolygon.id === polygon.id) {
              return {
                ...labelPolygon,
                labelId: labelNames[labelIndex].id,
                status: LabelStatus.ACCEPTED,
              };
            }
            return labelPolygon;
          }
        );
        store.dispatch(updateActiveLabelId(polygon.id));
        break;
      }
      case LabelType.IMAGE_RECOGNITION: {
        const labelId: string = labelNames[labelIndex].id;
        if (imageData.labelNameIds.includes(labelId)) {
          newImageData.labelNameIds = remove(
            imageData.labelNameIds,
            (element: string) => element !== labelId
          );
        } else {
          newImageData.labelNameIds = imageData.labelNameIds.concat(labelId);
        }
        break;
      }
    }

    return newImageData;
  }
}
