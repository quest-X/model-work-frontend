import {FrameExtractorService} from '../../../services/FrameExtractorService';
import {store} from '../../../index';
import React from 'react';
import {createPortal} from 'react-dom';
import './InferenceResultsView.scss';
import {DepthInferenceResults} from './DepthInferenceResults';
import type {BrowserDepthDetails} from '../../../logic/actions/BrowserTaskActions';
import {connect, shallowEqual} from 'react-redux';
import {AppState} from '../../../store';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {SegmentationResult, isObbResultMetadata} from '../../../store/ai/types';
import {ImageData, LabelName, LabelPolygon} from '../../../store/labels/types';
import {updateSegmentationResults as updateSegmentationResultsAction} from '../../../store/ai/actionCreators';
import {updateActiveLabelId as updateActiveLabelIdAction} from '../../../store/labels/actionCreators';
import {LabelActions} from '../../../logic/actions/LabelActions';
import {EditorActions} from '../../../logic/actions/EditorActions';
import {EditorModel} from '../../../staticModels/EditorModel';
import {inferenceThumbnailCache} from '../../../utils/InferenceThumbnailCache';
import {VideoThumbnailService} from '../../../services/VideoThumbnailService';
import {COCO_KEYPOINT_NAMES, COCO_KEYPOINT_NAMES_ZH, PoseKeypoint} from '../../../data/Pose';

type DisplayResult = SegmentationResult & {
    _labelRectId?: string;
    _labelPolygonId?: string;
    poseKeypoints?: PoseKeypoint[];
    poseClassId?: number;
    poseTrackId?: number;
};

const THUMBNAIL_SIZE = 60;
const THUMBNAIL_CONCURRENCY = 3;

const polygonModelName = (polygon: LabelPolygon, obbModelName?: string): string | undefined =>
    obbModelName || (typeof polygon.extra?.browserSegmentationModel === 'string'
        ? polygon.extra.browserSegmentationModel : polygon.annotationModel);

// 把 labelPolygons（分割标注）映射成展示用结构，兜底 segmentationResults Map 为空的情况
// 返回 shape 与 SegmentationAPIDetector.convertToUnifiedFormat 一致
function polygonsToDisplay(polys: LabelPolygon[], labelNames: LabelName[]): DisplayResult[] {
    return polys.map((p, idx) => {
        const obb = isObbResultMetadata(p.extra?.obb) ? p.extra.obb : undefined;
        const classId = obb?.classId ?? idx;
        const modelName = polygonModelName(p, obb?.modelName);
        const labelName = labelNames.find(ln => ln.id === p.labelId);
        const name = labelName?.name || p.suggestedLabel || 'unknown';
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        const maskData: [number, number][] = [];
        for (const v of p.vertices) {
            if (v.x < x1) x1 = v.x;
            if (v.y < y1) y1 = v.y;
            if (v.x > x2) x2 = v.x;
            if (v.y > y2) y2 = v.y;
            maskData.push([v.x, v.y]);
        }
        if (!isFinite(x1)) { x1 = y1 = x2 = y2 = 0; }
        // Shoelace area
        let area = 0;
        for (let i = 0; i < maskData.length; i++) {
            const [ax, ay] = maskData[i];
            const [bx, by] = maskData[(i + 1) % maskData.length];
            area += ax * by - bx * ay;
        }
        area = Math.abs(area) / 2;
        const confidence = typeof p.confidence === 'number' && Number.isFinite(p.confidence)
            ? p.confidence : NaN;
        return {
            class_id: classId,
            class_name: name,
            confidence,
            modelSource: p.annotationSource,
            modelName,
            info: { id: classId, name, confidence, modelSource: p.annotationSource, modelName },
            bbox: { x1, y1, x2, y2, width: x2 - x1, height: y2 - y1 },
            mask: { area, mask_data: maskData },
            obb,
            _labelPolygonId: p.id,
        };
    });
}

function obbMeasurements(result: DisplayResult) {
    const points = result.obb && result.mask?.mask_data;
    if (!points || points.length !== 4) return null;
    const [first, second, third] = points;
    const angle = Math.atan2(second[1] - first[1], second[0] - first[0]) * 180 / Math.PI;
    return {
        center: [(first[0] + third[0]) / 2, (first[1] + third[1]) / 2],
        width: Math.hypot(second[0] - first[0], second[1] - first[1]),
        height: Math.hypot(third[0] - second[0], third[1] - second[1]),
        angle: (angle + 180) % 180,
        corners: points.map(([x, y]) => `(${Math.round(x)}, ${Math.round(y)})`).join(' · '),
    };
}

const PoseResultMetadata: React.FC<{result: DisplayResult; zh: boolean}> = ({result, zh}) => {
    if (!result.poseKeypoints) return null;
    return <>
        <div className="DetailRow">
            <span className="DetailLabel">{zh ? '类别 ID' : 'Class ID'}:</span>
            <span className="DetailValue">{result.poseClassId ?? result.class_id}</span>
        </div>
        {result.poseTrackId !== undefined && <div className="DetailRow">
            <span className="DetailLabel">{zh ? '跟踪 ID' : 'Track ID'}:</span>
            <span className="DetailValue">{result.poseTrackId}</span>
        </div>}
        <div className="DetailRow">
            <span className="DetailLabel">{zh ? '模型' : 'Model'}:</span>
            <span className="DetailValue" title={result.modelName}>{result.modelName}</span>
        </div>
    </>;
};

const ResultGeometryDetails: React.FC<{
    result: DisplayResult; index: number; zh: boolean;
    labels: {objectId: string; coordinates: string; size: string; area: string};
}> = ({result, index, zh, labels}) => {
    const obb = obbMeasurements(result);
    return <div className="ResultDetails">
        <div className="DetailRow">
            <span className="DetailLabel">{labels.objectId}:</span>
            <span className="DetailValue">{index + 1}</span>
        </div>
        {obb && <>
            <div className="DetailRow">
                <span className="DetailLabel">{zh ? '类别 ID' : 'Class ID'}:</span>
                <span className="DetailValue">{result.obb?.classId}</span>
            </div>
            {result.obb?.trackId !== undefined && <div className="DetailRow">
                <span className="DetailLabel">{zh ? '跟踪 ID' : 'Track ID'}:</span>
                <span className="DetailValue">{result.obb.trackId}</span>
            </div>}
            <div className="DetailRow">
                <span className="DetailLabel">{zh ? '模型' : 'Model'}:</span>
                <span className="DetailValue" title={result.obb?.modelName}>{result.obb?.modelName}</span>
            </div>
        </>}
        <PoseResultMetadata result={result} zh={zh}/>
        {!obb && <div className="DetailRow">
            <span className="DetailLabel">{labels.coordinates}:</span>
            <span className="DetailValue">({Math.round(result.bbox.x1)},{Math.round(result.bbox.y1)},{Math.round(result.bbox.x2)},{Math.round(result.bbox.y2)})</span>
        </div>}
        {obb && <>
            <div className="DetailRow">
                <span className="DetailLabel">{zh ? '中心' : 'Center'}:</span>
                <span className="DetailValue">({obb.center.map(Math.round).join(', ')}) px</span>
            </div>
            <div className="DetailRow">
                <span className="DetailLabel">{zh ? '旋转宽高' : 'Rotated size'}:</span>
                <span className="DetailValue">{Math.round(obb.width)} × {Math.round(obb.height)} px</span>
            </div>
            <div className="DetailRow">
                <span className="DetailLabel">{zh ? '角度' : 'Angle'}:</span>
                <span className="DetailValue">{obb.angle.toFixed(1)}°</span>
            </div>
        </>}
        {!result.mask && <div className="DetailRow">
            <span className="DetailLabel">{labels.size}:</span>
            <span className="DetailValue">{Math.round(result.bbox.width)} × {Math.round(result.bbox.height)}</span>
        </div>}
        {result.mask && <div className="DetailRow">
            <span className="DetailLabel">{labels.area}:</span>
            <span className="DetailValue">{Math.round(result.mask.area)} px²</span>
        </div>}
    </div>;
};

function getThumbnailKey(imageId: string, result: DisplayResult): string {
    const linkedAnnotationId = result._labelRectId || result._labelPolygonId;
    const className = (result.info?.name || result.class_name || 'unknown').trim().toLowerCase();
    const {x1, y1, x2, y2} = result.bbox;
    const geometryKey = `${x1},${y1},${x2},${y2},${result.mask?.area || 0}`;
    return `${imageId}:${linkedAnnotationId || `${className}:${geometryKey}`}`;
}

async function resolveVideoThumbnailFrame(
    imageData: ImageData, isVideoFile: boolean, signal: AbortSignal
): Promise<File | HTMLCanvasElement | null> {
    const state = store.getState();
    const frameIndex = state.labels.imagesData.findIndex(frame => frame.id === imageData.id);
    if (frameIndex < 0) return null;
    const video = state.video?.activeVideo;
    const sessionId = video?.sessionId || EditorModel.videoSessionId;
    try {
        if (sessionId) {
            return (await FrameExtractorService.fetchFrameRange(sessionId, frameIndex, 1))[0] || null;
        }
        const extracted = video?.preExtractedFrames?.[frameIndex] || EditorModel.videoFrameFiles[frameIndex];
        if (extracted?.size) return extracted;

        // The playback image may only carry geometry. Crop a decoded snapshot of the requested frame.
        const original = isVideoFile ? imageData.fileData : video?.fileData;
        if (!original?.size || !(video?.fps > 0)) return null;
        return await VideoThumbnailService.captureFullFrame(original, frameIndex / video.fps, signal);
    } catch {
        return null;
    }
}

async function resolveThumbnailSource(
    imageData: ImageData,
    signal: AbortSignal
): Promise<CanvasImageSource | null> {
    let fileData = imageData.fileData;
    if (!fileData) return null;

    const isVideo = fileData.type?.startsWith('video/') ||
        /\.(mp4|webm|mov|avi|mkv)$/i.test(fileData.name || '');
    const isFramePlaceholder = fileData instanceof File && fileData.size === 0;
    if (isVideo || isFramePlaceholder) {
        const frame = await resolveVideoThumbnailFrame(imageData, isVideo, signal);
        if (!frame) return null;
        if (frame instanceof HTMLCanvasElement) return frame;
        fileData = frame;
    }
    if (signal.aborted) return null;

    return new Promise<CanvasImageSource | null>((resolve) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        let objectUrl: string | null = null;
        const finish = (source: CanvasImageSource | null) => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            resolve(signal.aborted ? null : source);
        };
        image.onload = () => finish(image);
        image.onerror = () => finish(null);

        if (typeof fileData === 'string') {
            image.src = fileData;
        } else if (fileData instanceof Blob) {
            objectUrl = URL.createObjectURL(fileData);
            image.src = objectUrl;
        } else {
            finish(null);
        }
    });
}

function cropThumbnail(source: CanvasImageSource, result: DisplayResult, preview = false): Promise<Blob | null> {
    return new Promise(resolve => {
        try {
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            if (!context) {
                resolve(null);
                return;
            }

            const {x1, y1, x2, y2} = result.bbox;
            const width = x2 - x1;
            const height = y2 - y1;
            if (width <= 0 || height <= 0) {
                resolve(null);
                return;
            }

            const scale = preview ? Math.min(1, 2048 / Math.max(width, height)) : 0;
            canvas.width = preview ? Math.max(1, Math.round(width * scale)) : THUMBNAIL_SIZE;
            canvas.height = preview ? Math.max(1, Math.round(height * scale)) : THUMBNAIL_SIZE;

            const maskPolygon: [number, number][] | undefined =
                Array.isArray(result.mask) ? result.mask
                : result.mask?.mask_data ? result.mask.mask_data
                : undefined;
            const hasMask = maskPolygon && maskPolygon.length > 2;

            if (hasMask) {
                context.save();
                context.beginPath();
                const scaleX = canvas.width / width;
                const scaleY = canvas.height / height;
                maskPolygon.forEach(([maskX, maskY], index) => {
                    const canvasX = (maskX - x1) * scaleX;
                    const canvasY = (maskY - y1) * scaleY;
                    if (index === 0) context.moveTo(canvasX, canvasY);
                    else context.lineTo(canvasX, canvasY);
                });
                context.closePath();
                context.clip();
                context.drawImage(
                    source,
                    x1,
                    y1,
                    width,
                    height,
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );
                context.restore();
            } else {
                context.drawImage(
                    source,
                    x1,
                    y1,
                    width,
                    height,
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );
            }

            canvas.toBlob(resolve, hasMask ? 'image/png' : 'image/jpeg', 0.84);
        } catch {
            resolve(null);
        }
    });
}

function renderThumbnail(
    thumbnailUrl: string | undefined,
    hasFileData: boolean,
    thumbnailFailed: boolean,
    alt: string
): React.ReactNode {
    if (thumbnailUrl) {
        return <img src={thumbnailUrl} alt={alt} className="ThumbnailImage"/>;
    }
    if (hasFileData && !thumbnailFailed) {
        return <div className="LoadingThumbnail"><span>⏳</span></div>;
    }
    return <div className="NoThumbnail"><span>📷</span></div>;
}

export type InferencePreviewSelection = {result: SegmentationResult; image: ImageData};

export const ResultImagePreview: React.FC<{
    result: SegmentationResult;
    image: ImageData;
    language: Language;
    onClose: () => void;
}> = ({result, image, language, onClose}) => {
    const zh = language === Language.CHINESE;
    const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
    const [previewFailed, setPreviewFailed] = React.useState(false);
    const closeButton = React.useRef<HTMLButtonElement>(null);
    const onCloseRef = React.useRef(onClose);
    onCloseRef.current = onClose;

    React.useEffect(() => {
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        closeButton.current?.focus();
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onCloseRef.current();
            } else if (event.key === 'Tab') {
                event.preventDefault();
                closeButton.current?.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            document.removeEventListener('keydown', handleKeyDown, true);
            previousFocus?.focus();
        };
    }, []);

    React.useEffect(() => {
        const controller = new AbortController();
        let objectUrl: string | null = null;
        setPreviewUrl(null);
        setPreviewFailed(false);
        void (async () => {
            const source = await resolveThumbnailSource(image, controller.signal);
            const blob = source && await cropThumbnail(source, result, true);
            if (controller.signal.aborted) return;
            if (!blob) { setPreviewFailed(true); return; }
            objectUrl = URL.createObjectURL(blob);
            setPreviewUrl(objectUrl);
        })().catch(() => { if (!controller.signal.aborted) setPreviewFailed(true); });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [result, image?.id, image?.fileData]);

    return createPortal(
        <div className="InferenceImagePreviewBackdrop" onClick={event => {
            if (event.target === event.currentTarget) onClose();
        }}>
            <div className="InferenceImagePreviewDialog" role="dialog" aria-modal="true"
                aria-label={zh ? '图片预览' : 'Image preview'}>
                <div className="InferenceImagePreviewHeader">
                    <strong>{zh ? '图片预览' : 'Image preview'}</strong>
                    <button ref={closeButton} type="button"
                        aria-label={zh ? '关闭图片预览' : 'Close image preview'} onClick={onClose}>×</button>
                </div>
                <div className="InferenceImagePreviewImage">
                    {previewUrl && <img src={previewUrl} alt={result.info?.name || result.class_name}/>}
                    {!previewUrl && <p role={previewFailed ? 'alert' : 'status'}>
                        {previewFailed ? (zh ? '图片加载失败' : 'Image could not be loaded')
                            : (zh ? '正在加载图片…' : 'Loading image…')}
                    </p>}
                </div>
            </div>
        </div>, document.body
    );
};

interface OwnProps {
    previewImageId?: string;
    depth?: BrowserDepthDetails;
    depthPreview?: string;
    onOpenDepthPreview?: () => void;
    onPreviewResult?: (selection: InferencePreviewSelection) => void;
}

interface IProps extends OwnProps {
    previewFrameNumber?: number;
    language: Language;
    suggestedLabelList: string[];
    segmentationResults: SegmentationResult[];
    activeImageData: ImageData | null;
    labelNames: LabelName[];
    isVideoMode: boolean;
    updateSegmentationResults: (results: SegmentationResult[], imageId?: string) => void;
    updateActiveLabelId: (activeLabelId: string | null) => void;
}

const InferenceResultsView: React.FC<IProps> = ({language, suggestedLabelList, segmentationResults, activeImageData, labelNames, updateSegmentationResults, updateActiveLabelId, previewFrameNumber, onPreviewResult, depth, depthPreview, onOpenDepthPreview}) => {
    const currentTexts = LanguageConfig[language];
    const zh = language === Language.CHINESE;

    const [activeTab, setActiveTab] = React.useState<'all' | 'detect' | 'segment'>('all');

    /** 返回与 result 最匹配的标注对象的 ID（labelPolygon 或 labelRect），找不到返回 null */
    const findBestMatchingLabelId = (result: DisplayResult): string | null => {
        if (!activeImageData) return null;
        const linkedLabelId = result._labelPolygonId || result._labelRectId;
        if (linkedLabelId) return linkedLabelId;
        const resultName = (result.info?.name || result.class_name).toLowerCase();
        const resultCenterX = result.bbox.x1 + result.bbox.width / 2;
        const resultCenterY = result.bbox.y1 + result.bbox.height / 2;

        // 分割结果 → 找 labelPolygon
        if (result.mask) {
            const resultModel = result.info?.modelName || result.modelName;
            const candidates = activeImageData.labelPolygons.filter(polygon => {
                if (!polygon.isCreatedByAI) return false;
                const polygonModel = polygonModelName(polygon,
                    isObbResultMetadata(polygon.extra?.obb) ? polygon.extra.obb.modelName : undefined);
                if (resultModel && polygonModel && resultModel !== polygonModel) return false;
                const labelName = labelNames.find(ln => ln.id === polygon.labelId);
                if (labelName && labelName.name.toLowerCase() === resultName) return true;
                if (polygon.suggestedLabel && polygon.suggestedLabel.toLowerCase() === resultName) return true;
                return false;
            });
            if (candidates.length === 0) return null;
            let best = candidates[0];
            let minD = Number.MAX_VALUE;
            candidates.forEach(polygon => {
                if (polygon.vertices.length === 0) return;
                const cx = polygon.vertices.reduce((s, v) => s + v.x, 0) / polygon.vertices.length;
                const cy = polygon.vertices.reduce((s, v) => s + v.y, 0) / polygon.vertices.length;
                const d = Math.sqrt(Math.pow(resultCenterX - cx, 2) + Math.pow(resultCenterY - cy, 2));
                if (d < minD) { minD = d; best = polygon; }
            });
            return best.id;
        }

        // 普通检测结果 → 找 labelRect
        const candidateLabelRects = activeImageData.labelRects.filter(labelRect => {
            if (!labelRect.isCreatedByAI) return false;
            const labelName = labelNames.find(ln => ln.id === labelRect.labelId);
            if (labelName && labelName.name.toLowerCase() === resultName) return true;
            if (labelRect.suggestedLabel && labelRect.suggestedLabel.toLowerCase() === resultName) return true;
            return false;
        });
        if (candidateLabelRects.length === 0) return null;
        let bestRect = candidateLabelRects[0];
        let minD = Number.MAX_VALUE;
        candidateLabelRects.forEach(labelRect => {
            const rectCenterX = labelRect.rect.x + labelRect.rect.width / 2;
            const rectCenterY = labelRect.rect.y + labelRect.rect.height / 2;
            const d = Math.sqrt(Math.pow(resultCenterX - rectCenterX, 2) + Math.pow(resultCenterY - rectCenterY, 2));
            if (d < minD) { minD = d; bestRect = labelRect; }
        });
        return bestRect.id;
    };

    const handleDeleteSegmentationResult = (result: DisplayResult) => {
        if (!activeImageData) return;

        // Display cards are filtered/merged; their indices are not cache indices.
        const cachedIndex = segmentationResults.indexOf(result);
        if (cachedIndex >= 0) {
            updateSegmentationResults(
                segmentationResults.filter((_, index) => index !== cachedIndex),
                activeImageData.id
            );
        }

        const labelId = findBestMatchingLabelId(result);
        if (!labelId) return;
        if (result.mask) {
            LabelActions.deletePolygonLabelById(activeImageData.id, labelId);
            EditorActions.fullRender();
        } else {
            LabelActions.deleteRectLabelById(activeImageData.id, labelId);
        }
    };

    const handleClickSegmentationResult = (result: DisplayResult) => {
        updateActiveLabelId(findBestMatchingLabelId(result));
    };

    const handleMouseEnterSegmentationResult = (result: DisplayResult) => {
        const id = findBestMatchingLabelId(result);
        if (id) updateActiveLabelId(id);
    };

    const handleMouseLeaveSegmentationResult = () => {
        updateActiveLabelId(null);
    };

    const getLabelColor = (className: string): string => {
        if (!className) return '#00c2ff';
        const matchingLabel = labelNames.find(label => label?.name?.toLowerCase() === className.toLowerCase());
        return matchingLabel?.color || '#00c2ff';
    };

    const getConfidenceColor = (confidence: number): string => {
        const pct = confidence * 100;
        if (pct >= 80) return '#28a745';
        if (pct >= 60) return '#ffc107';
        return '#dc3545';
    };

    const getConfidenceBackgroundColor = (confidence: number): string => {
        const pct = confidence * 100;
        if (pct >= 80) return 'rgba(40, 167, 69, 0.2)';
        if (pct >= 60) return 'rgba(255, 193, 7, 0.2)';
        return 'rgba(220, 53, 69, 0.2)';
    };

    const getConfidenceBadge = (result: DisplayResult) => {
        const confidence = result.info?.confidence ?? result.confidence;
        const modelName = result.info?.modelName || result.modelName;
        const modelSource = result.info?.modelSource || result.modelSource;
        const modelLabel = modelName || modelSource;
        if (Number.isFinite(confidence)) {
            return {
                text: `${((confidence as number) * 100).toFixed(1)}%`,
                title: modelName || undefined,
                style: {
                    color: getConfidenceColor(confidence as number),
                    backgroundColor: getConfidenceBackgroundColor(confidence as number),
                },
            };
        }
        return {
            text: modelLabel || '--',
            title: modelName || undefined,
            style: modelLabel
                ? {color: '#8ab4f8', backgroundColor: 'rgba(138, 180, 248, 0.16)'}
                : {color: '#666', backgroundColor: 'rgba(102, 102, 102, 0.15)'},
        };
    };

    const currentLabelIds = React.useMemo(
        () => new Set(labelNames.map(labelName => labelName.id)),
        [labelNames]
    );
    const currentLabelNames = React.useMemo(
        () => new Set(labelNames.map(labelName => labelName.name.trim().toLowerCase()).filter(Boolean)),
        [labelNames]
    );
    const matchesCurrentLabel = React.useCallback((labelId: string | null, suggestedLabel?: string) => {
        if (labelId && currentLabelIds.has(labelId)) return true;
        const normalizedSuggestedLabel = suggestedLabel?.trim().toLowerCase();
        return !!normalizedSuggestedLabel && currentLabelNames.has(normalizedSuggestedLabel);
    }, [currentLabelIds, currentLabelNames]);

    // 检测结果：从 labelRects 读取 AI 创建且仍对应现有类别的矩形
    const allDetResults = React.useMemo(() => {
        if (!activeImageData) return [];
        const aiRects = activeImageData.labelRects.filter(
            rect => rect.isCreatedByAI && matchesCurrentLabel(rect.labelId, rect.suggestedLabel)
        );
        return aiRects.map((rect, idx) => {
            const name = labelNames.find(ln => ln.id === rect.labelId)?.name || rect.suggestedLabel || 'unknown';
            const confidence = typeof rect.confidence === 'number' && Number.isFinite(rect.confidence)
                ? rect.confidence : NaN;
            return {
                class_id: idx,
                class_name: name,
                confidence,
                modelSource: rect.annotationSource,
                modelName: rect.annotationModel,
                info: { id: idx, name, confidence, modelSource: rect.annotationSource, modelName: rect.annotationModel },
                bbox: { x1: rect.rect.x, y1: rect.rect.y, x2: rect.rect.x + rect.rect.width, y2: rect.rect.y + rect.rect.height, width: rect.rect.width, height: rect.rect.height },
                mask: null,
                poseKeypoints: rect.poseKeypoints,
                poseClassId: rect.sourceClassId,
                poseTrackId: rect.poseTrackId,
                _labelRectId: rect.id,
            };
        });
    }, [activeImageData, labelNames, matchesCurrentLabel]);

    // 合并最新推理缓存与已保存的多边形；缓存会被下一次模型推理覆盖。
    const allSegResults = React.useMemo(() => {
        const currentCachedResults = segmentationResults.filter(result => {
            const className = (result.info?.name || result.class_name || '').trim().toLowerCase();
            // Detection is already represented by labelRects. Keeping mask-less
            // cached detections here produced duplicate cards and duplicate crops.
            return !!result.mask && currentLabelNames.has(className);
        });
        if (!activeImageData) return currentCachedResults;
        const aiPolys = activeImageData.labelPolygons.filter(
            polygon => polygon.isCreatedByAI && matchesCurrentLabel(polygon.labelId, polygon.suggestedLabel)
        );
        const polygonResults = polygonsToDisplay(aiPolys, labelNames);
        const matchedPolygons = new Set<string>();
        currentCachedResults.forEach(cached => {
            const name = (cached.info?.name || cached.class_name).toLowerCase();
            const model = cached.info?.modelName || cached.modelName;
            const centerX = cached.bbox.x1 + cached.bbox.width / 2;
            const centerY = cached.bbox.y1 + cached.bbox.height / 2;
            const match = polygonResults.filter(polygon =>
                !matchedPolygons.has(polygon._labelPolygonId) &&
                (polygon.info?.name || polygon.class_name).toLowerCase() === name &&
                (!model || !polygon.modelName || polygon.modelName === model)
            ).sort((a, b) => {
                const distance = (result: DisplayResult) =>
                    Math.hypot(result.bbox.x1 + result.bbox.width / 2 - centerX,
                        result.bbox.y1 + result.bbox.height / 2 - centerY);
                return distance(a) - distance(b);
            })[0];
            if (match?._labelPolygonId) matchedPolygons.add(match._labelPolygonId);
        });
        return [...currentCachedResults, ...polygonResults.filter(result =>
            !matchedPolygons.has(result._labelPolygonId))];
    }, [segmentationResults, activeImageData, labelNames, currentLabelNames, matchesCurrentLabel]);

    // 合并并按 activeTab 过滤
    const displayResults = React.useMemo(() => {
        const all = [...allSegResults, ...allDetResults];
        if (activeTab === 'detect') return all.filter(r => !r.mask);
        if (activeTab === 'segment') return all.filter(r => !!r.mask);
        return all;
    }, [allSegResults, allDetResults, activeTab]);

    const hasDet = allDetResults.length > 0;
    const hasSeg = allSegResults.length > 0;
    const showTabs = hasDet && hasSeg;

    const [thumbnails, setThumbnails] = React.useState<Record<string, string>>({});
    const [failedThumbnailKeys, setFailedThumbnailKeys] = React.useState<Record<string, boolean>>({});
    const imageId = activeImageData?.id;

    React.useEffect(() => {
        setActiveTab('all');
    }, [imageId]);

    React.useEffect(() => {
        if (!imageId || !activeImageData || displayResults.length === 0) {
            setThumbnails({});
            setFailedThumbnailKeys({});
            return undefined;
        }

        const controller = new AbortController();
        const {signal} = controller;
        const thumbnailJobs = displayResults.map(result => {
            const displayResult = result as DisplayResult;
            return {
                result: displayResult,
                key: getThumbnailKey(imageId, displayResult),
            };
        });
        const cachedThumbnails: Record<string, string> = {};
        const uncachedJobs = thumbnailJobs.filter(job => {
            const cachedUrl = inferenceThumbnailCache.get(job.key);
            if (!cachedUrl) return true;
            cachedThumbnails[job.key] = cachedUrl;
            return false;
        });
        setThumbnails(cachedThumbnails);
        setFailedThumbnailKeys({});

        if (uncachedJobs.length === 0) {
            return undefined;
        }

        const generateMissingThumbnails = async () => {
            const source = await resolveThumbnailSource(activeImageData, signal);
            if (signal.aborted) return;
            if (!source) {
                const failures = Object.fromEntries(uncachedJobs.map(job => [job.key, true]));
                setFailedThumbnailKeys(failures);
                return;
            }

            let cursor = 0;
            const worker = async (): Promise<void> => {
                if (signal.aborted || cursor >= uncachedJobs.length) return;
                const job = uncachedJobs[cursor++];
                const url = await inferenceThumbnailCache.getOrCreate(
                    job.key,
                    () => cropThumbnail(source, job.result)
                );
                if (signal.aborted) return;
                if (url) {
                    setThumbnails(previous => ({...previous, [job.key]: url}));
                } else {
                    setFailedThumbnailKeys(previous => ({...previous, [job.key]: true}));
                }
                return worker();
            };
            const workerCount = Math.min(THUMBNAIL_CONCURRENCY, uncachedJobs.length);
            await Promise.all(Array.from({length: workerCount}, () => worker()));
        };

        void generateMissingThumbnails();
        return () => controller.abort();
    }, [activeImageData, displayResults, imageId]);

    const renderDepthResult = () => depth && (
        <DepthInferenceResults details={depth} language={language} preview={depthPreview}
            onOpenPreview={onOpenDepthPreview}/>
    );
    const renderEmptyResults = () => depth ? null : (
        <div className="EmptyResults">
            <img src="/ico/brain.png" alt="AI" className="EmptyIcon"/>
            <div className="EmptyText">{currentTexts.aiInference.results.noResults}</div>
        </div>
    );

    return (
        <div className="InferenceResultsView" data-preview-frame={previewFrameNumber}>
            <div className="Header">
                <div className="HeaderText">{currentTexts.aiInference.results.title}{previewFrameNumber ? ` · ${zh ? "帧" : "Frame"} ${previewFrameNumber}` : ""}</div>
            </div>
            {showTabs && (
                <div className="TabBar">
                    <button className={`Tab${activeTab === 'all' ? ' active' : ''}`} onClick={() => setActiveTab('all')}>
                        {zh ? '全部' : 'All'}
                    </button>
                    <button className={`Tab${activeTab === 'detect' ? ' active' : ''}`} onClick={() => setActiveTab('detect')}>
                        {zh ? '检测' : 'Detection'}
                    </button>
                    <button className={`Tab${activeTab === 'segment' ? ' active' : ''}`} onClick={() => setActiveTab('segment')}>
                        {zh ? '分割' : 'Segmentation'}
                    </button>
                </div>
            )}
            <div className="Content">
                {renderDepthResult()}
                {displayResults.length > 0 ? (
                    <div className="SegmentationResultsList">
                        {displayResults.map((result, index) => {
                            const displayResult = result as DisplayResult;
                            const thumbnailKey = imageId ? getThumbnailKey(imageId, displayResult) : '';
                            const thumbnailUrl = thumbnails[thumbnailKey];
                            const thumbnailFailed = failedThumbnailKeys[thumbnailKey];
                            const badge = getConfidenceBadge(displayResult);
                            const obb = obbMeasurements(displayResult);
                            return (
                            <div key={`${thumbnailKey}:${index}`} className="SegmentationResultItem"
                                onClick={() => handleClickSegmentationResult(result)}
                                onMouseEnter={() => handleMouseEnterSegmentationResult(result)}
                                onMouseLeave={handleMouseLeaveSegmentationResult}
                                style={{ cursor: 'pointer' }}>
                                <button className="DeleteButton"
                                    onClick={(e) => { e.stopPropagation(); handleDeleteSegmentationResult(result); }}
                                    title="删除此推理结果">×</button>
                                <div className="ResultHeader">
                                    <div className="ClassName" style={{color: getLabelColor(result.info?.name || result.class_name)}}>
                                        {result.info?.name || result.class_name}
                                    </div>
                                    <div className="Confidence" title={badge.title} style={badge.style}>
                                        {badge.text}
                                    </div>
                                </div>
                                <div className="ResultContent">
                                    <div className="ThumbnailContainer">
                                        <button type="button" className="Thumbnail"
                                            disabled={!thumbnailUrl}
                                            aria-label={zh ? '查看图片' : 'View image'}
                                            onClick={event => {
                                                event.stopPropagation();
                                                if (activeImageData) onPreviewResult?.({result: displayResult, image: activeImageData});
                                            }}>
                                            {renderThumbnail(
                                                thumbnailUrl,
                                                !!activeImageData?.fileData,
                                                thumbnailFailed,
                                                `${result.info?.name || result.class_name} thumbnail`
                                            )}
                                        </button>
                                    </div>
                                    <ResultGeometryDetails result={displayResult} index={index} zh={zh}
                                        labels={currentTexts.aiInference.results}/>
                                </div>
                                {obb && <div className="OBBCorners">
                                    <span>{zh ? '四角坐标' : 'Corners'}:</span> {obb.corners}
                                </div>}
                                {displayResult.poseKeypoints && <details className="PoseKeypointDetails"
                                    onClick={event => event.stopPropagation()}>
                                    <summary>{zh ? '推理关键点' : 'Predicted keypoints'}：
                                        {displayResult.poseKeypoints.filter(point => point.confidence >= .25).length}
                                        /{displayResult.poseKeypoints.length}
                                    </summary>
                                    {displayResult.poseKeypoints.map(point => <div className="PoseKeypointRow" key={point.index}>
                                        <span>{(zh ? COCO_KEYPOINT_NAMES_ZH : COCO_KEYPOINT_NAMES)[point.index] || `#${point.index}`}</span>
                                        <span>({point.x.toFixed(1)}, {point.y.toFixed(1)})</span>
                                        <span>{(point.confidence * 100).toFixed(1)}%</span>
                                    </div>)}
                                    <small>{zh ? '原始推理值；低于 25% 的点不在画布绘制' :
                                        'Original predictions; points below 25% are not drawn'}</small>
                                </details>}
                            </div>
                            );
                        })}
                    </div>
                ) : suggestedLabelList && suggestedLabelList.length > 0 ? (
                    <div className="ResultsList">
                        <div className="SectionTitle">{language === 'zh' ? '建议标签' : 'Suggested Labels'}</div>
                        {suggestedLabelList.map((label, index) => (
                            <div key={index} className="ResultItem"><div className="ResultLabel">{label}</div></div>
                        ))}
                    </div>
                ) : renderEmptyResults()}
            </div>
        </div>
    );
};

const mapStateToProps = (state: AppState, ownProps: OwnProps) => {
    const index = ownProps.previewImageId
        ? state.labels.imagesData.findIndex(image => image.id === ownProps.previewImageId)
        : state.labels.activeImageIndex;
    const image = state.labels.imagesData[index] || null;
    return {
        language: state.general.language,
        suggestedLabelList: state.ai.suggestedLabelList,
        segmentationResults: image ? state.ai.imageSegmentationResults.get(image.id) ?? [] : [],
        activeImageData: image,
        labelNames: state.labels.labels,
        isVideoMode: state.video?.isVideoMode || false,
        previewFrameNumber: ownProps.previewImageId && index >= 0 ? index + 1 : undefined,
    };
};

const mapDispatchToProps = {
    updateSegmentationResults: updateSegmentationResultsAction,
    updateActiveLabelId: updateActiveLabelIdAction
};

export default connect(mapStateToProps, mapDispatchToProps, null, { areStatePropsEqual: shallowEqual })(InferenceResultsView);
