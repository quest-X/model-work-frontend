import {IRect} from '../../interfaces/IRect';
import {Action} from '../Actions';
import {LabelType} from '../../data/enums/LabelType';
import {IPoint} from '../../interfaces/IPoint';
import {LabelStatus} from '../../data/enums/LabelStatus';
import type {PoseKeypoint} from '../../data/Pose';
import {ILine} from '../../interfaces/ILine';
import type {InferenceResultsPatch} from '../ai/types';

export type Annotation = {
    id: string;
    labelId: string | null;
    isVisible: boolean;
}

export type LabelRect = Annotation & {
    sourceClassName?: string;
    sourceClassId?: number;
    /** Provider label and exact model that produced an external-model box. */
    annotationSource?: string;
    annotationModel?: string;
    rect: IRect;
    isCreatedByAI: boolean;
    status: LabelStatus;
    suggestedLabel: string;
    confidence?: number; // AI 检测置信度 (0-1)
    poseGroupId?: string;
    poseKeypoints?: PoseKeypoint[];
    poseTrackId?: number;
    /** SAM prompt 标记：isPrompt=true 时为临时 prompt（推理后自动清除） */
    isPrompt?: boolean;
    /** 点 prompt 类型 */
    promptLabel?: 'positive' | 'negative';
}

export type LabelPoint = Annotation & {
    point: IPoint;
    isCreatedByAI: boolean;
    status: LabelStatus;
    suggestedLabel: string;
    confidence?: number;
    poseGroupId?: string;
    keypointIndex?: number;
    annotationModel?: string;
}

export type LabelPolygon = Annotation & {
    vertices: IPoint[];
    isCreatedByAI: boolean;
    status: LabelStatus;
    suggestedLabel: string;
    confidence?: number; // AI 分割置信度 (0-1)
    annotationSource?: string;
    annotationModel?: string;
    trackingGroupId?: string; // 同一次目标跟踪产出的所有帧 polygon 共享此 ID
    extra?: Record<string, unknown>; // 自定义后处理脚本注入的字段（含 overlays 等）
}

export type LabelLine = Annotation & {
    line: ILine;
    isCreatedByAI: boolean;
    status: LabelStatus;
    suggestedLabel: string;
}

export type LabelName = {
    name: string;
    id: string;
    color?: string;
}

/** Image-level result: a depth map has no editable box or polygon geometry. */
export type DepthEstimate = {
    preview: string;
    modelName: string;
    range: [number, number] | null;
    sourceWidth: number;
    sourceHeight: number;
    resultWidth: number;
    resultHeight: number;
    /** Read-only row-major depths across the reported metric range. Zero marks an invalid sample. */
    depthSamples?: Readonly<Uint16Array>;
    executionProvider?: 'wasm' | 'webgpu';
    speed?: {preprocess: number; inference: number; postprocess: number};
    visualization: {colormap: string; depthViz: string; depthAlpha: number};
};

export type DigitClassification = {
    digit: number;
    confidence: number;
};

export type ImageData = {
    id: string;
    fileData: File;
    loadStatus: boolean;
    labelRects: LabelRect[];
    labelPoints: LabelPoint[];
    labelLines: LabelLine[];
    labelPolygons: LabelPolygon[];
    labelNameIds: string[];
    depthEstimate?: DepthEstimate;
    digitClassification?: DigitClassification;
    annotationClearRevision?: number;

    // Multi-selection support
    isSelected?: boolean;
    isDeletedFrame?: boolean;

    // ROBOFLOW API
    isVisitedByRoboflowAPI: boolean;
}

export type LabelsState = {
    activeImageIndex: number;
    activeLabelNameId: string;
    activeLabelType: LabelType;
    activeLabelViewType: LabelType; // 新增：当前查看的标签视图类型
    activeLabelId: string | null;
    selectedLabelIds: string[];
    highlightedLabelId: string;
    imagesData: ImageData[];
    firstLabelCreatedFlag: boolean;
    labels: LabelName[];
    legacyLabelNames?: LabelName[];
}

interface UpdateActiveImageIndex {
    type: typeof Action.UPDATE_ACTIVE_IMAGE_INDEX;
    payload: {
        activeImageIndex: number;
    }
}

interface UpdateActiveLabelNameId {
    type: typeof Action.UPDATE_ACTIVE_LABEL_NAME_ID;
    payload: {
        activeLabelNameId: string;
    }
}

interface UpdateActiveLabelId {
    type: typeof Action.UPDATE_ACTIVE_LABEL_ID;
    payload: {
        activeLabelId: string;
    }
}

interface UpdateSelectedLabelIds {
    type: typeof Action.UPDATE_SELECTED_LABEL_IDS;
    payload: {selectedLabelIds: string[]};
}

interface UpdateHighlightedLabelId {
    type: typeof Action.UPDATE_HIGHLIGHTED_LABEL_ID;
    payload: {
        highlightedLabelId: string;
    }
}

interface UpdateActiveLabelType {
    type: typeof Action.UPDATE_ACTIVE_LABEL_TYPE;
    payload: {
        activeLabelType: LabelType;
    }
}

interface UpdateActiveLabelViewType {
    type: typeof Action.UPDATE_ACTIVE_LABEL_VIEW_TYPE;
    payload: {
        activeLabelViewType: LabelType;
    }
}

interface UpdateImageDataById {
    type: typeof Action.UPDATE_IMAGE_DATA_BY_ID;
    payload: {
        id: string;
        newImageData: ImageData;
    }
}

interface AddImageData {
    type: typeof Action.ADD_IMAGES_DATA;
    payload: {
        imageData: ImageData[];
    }
}

interface UpdateImageData {
    type: typeof Action.UPDATE_IMAGES_DATA;
    payload: {
        imageData: ImageData[];
        undoFromCurrent?: boolean;
        inferenceResultsPatch?: InferenceResultsPatch;
    }
}

interface UpdateLabelNames {
    type: typeof Action.UPDATE_LABEL_NAMES;
    payload: {
        labels: LabelName[];
        legacyLabelNames?: LabelName[];
    }
}

interface UpdateFirstLabelCreatedFlag {
    type: typeof Action.UPDATE_FIRST_LABEL_CREATED_FLAG;
    payload: {
        firstLabelCreatedFlag: boolean;
    }
}

interface SelectAllImages {
    type: typeof Action.SELECT_ALL_IMAGES;
    payload: {
        selectAll: boolean;
    }
}

interface ToggleImageSelection {
    type: typeof Action.TOGGLE_IMAGE_SELECTION;
    payload: {
        imageId: string;
    }
}

interface SelectImageRange {
    type: typeof Action.SELECT_IMAGE_RANGE;
    payload: {
        startIndex: number;
        endIndex: number;
    }
}

interface DeleteSelectedImages {
    type: typeof Action.DELETE_SELECTED_IMAGES;
    payload: {videoMode?: boolean; imageId?: string};
}

interface DeleteImageById {
    type: typeof Action.DELETE_IMAGE_BY_ID;
    payload: {
        id: string;
    }
}

export type LabelsActionTypes = UpdateActiveImageIndex
    | UpdateActiveLabelNameId
    | UpdateActiveLabelType
    | UpdateActiveLabelViewType
    | UpdateImageDataById
    | AddImageData
    | UpdateImageData
    | UpdateLabelNames
    | UpdateActiveLabelId
    | UpdateSelectedLabelIds
    | UpdateHighlightedLabelId
    | UpdateFirstLabelCreatedFlag
    | SelectAllImages
    | ToggleImageSelection
    | SelectImageRange
    | DeleteImageById
    | DeleteSelectedImages
