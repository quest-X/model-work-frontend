import {v4 as uuidv4} from 'uuid';
import type {Results} from '@ultralytics/yolo';
import type {BrowserTaskResult} from '../../demo/BrowserDepthModel';
import {store} from '../../index';
import {DetectionAPIDetector, DetectionResult} from '../../ai/DetectionAPIDetector';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {LabelType} from '../../data/enums/LabelType';
import {COCO_KEYPOINT_NAMES} from '../../data/Pose';
import {DepthEstimate, ImageData, LabelName, LabelPoint, LabelRect} from '../../store/labels/types';
import {updateActiveLabelType, updateActiveLabelViewType, updateImageDataById, updateLabelNames} from '../../store/labels/actionCreators';
import {addInferenceHistory, toggleImageAILabelsVisibility, toggleImageSegmentationLabelsVisibility, updateSegmentationResults} from '../../store/ai/actionCreators';
import {EditorModel} from '../../staticModels/EditorModel';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {FileUtil} from '../../utils/FileUtil';
import {LabelUtil} from '../../utils/LabelUtil';
import {BROWSER_DEPTH_VISUALIZATION, BROWSER_TASK_MODELS} from '../../demo/BrowserObjectDetector';
import {prepareBrowserImage, type PreparedBrowserImage} from '../../demo/BrowserImagePreparation';
import {BROWSER_DIGIT_MODEL, MNIST160_EXAMPLE_ID, mnistLabelNames} from '../../demo/DemoInferenceCatalog';
import {browserInstancePolygons} from '../../demo/BrowserInstanceSegmentation';
import {AISegmentationActions} from './AISegmentationActions';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';

export type BrowserDepthDetails = Omit<DepthEstimate, 'preview'>;

export type BrowserTaskOutcome = {title: string; detail: string; preview?: string; maskOverlay?: string; outputCount?: number;
    depth?: BrowserDepthDetails; digitClassification?: ImageData['digitClassification']; digitAnnotation?: boolean};

export function createDepthPreview({preview: imagePreview, ...depth}: DepthEstimate): BrowserTaskOutcome {
    const {range} = depth;
    return {title: '深度估计', detail: range ? `估计范围 ${range[0].toFixed(2)}–${range[1].toFixed(2)} 米` : '彩色深度图预览', outputCount: 1,
        preview: imagePreview, depth};
}

export function obbCorners(box: Results['obb'][number], scaleX = 1, scaleY = 1): [number, number][] {
    const cosine = Math.cos(box.angle), sine = Math.sin(box.angle);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
        const dx = sx * box.w / 2, dy = sy * box.h / 2;
        return [(box.x + dx * cosine - dy * sine) * scaleX,
            (box.y + dx * sine + dy * cosine) * scaleY];
    });
}

function saveBoxesAndPose(image: ImageData, results: Results, modelName: string, sx: number, sy: number): void {
    const state = store.getState();
    const current = state.labels.imagesData.find(item => item.id === image.id);
    if (!current) return;
    const labels: LabelName[] = [...state.labels.labels];
    const names = new Map(labels.map(label => [label.name, label]));
    const labelFor = (name: string) => {
        let label = names.get(name);
        if (!label) {
            label = LabelUtil.createLabelName(name);
            labels.push(label);
            names.set(name, label);
        }
        return label.id;
    };
    const detectionResults: DetectionResult[] = results.boxes.map(box => ({
        bbox: [box.x1 * sx, box.y1 * sy, box.x2 * sx, box.y2 * sy],
        info: {id: box.cls, name: box.name, confidence: box.conf, modelSource: 'browser', modelName},
    }));
    const poseGroupIds = results.keypoints.map(() => uuidv4());
    const rects: LabelRect[] = detectionResults.map((result, index) => {
        const [x1, y1, x2, y2] = result.bbox;
        return {id: uuidv4(), labelId: labelFor(result.info.name),
            rect: {x: x1, y: y1, width: x2 - x1, height: y2 - y1},
            isCreatedByAI: true, isVisible: true, status: LabelStatus.ACCEPTED,
            suggestedLabel: null, confidence: result.info.confidence,
            annotationSource: 'Ultralytics', annotationModel: modelName,
            sourceClassId: results.boxes[index].cls,
            poseGroupId: results.task === 'pose' ? poseGroupIds[index] : undefined,
            poseTrackId: results.task === 'pose' ? results.boxes[index].id : undefined,
            poseKeypoints: results.task === 'pose' ? results.keypoints[index]?.points.map(([x, y, confidence], keypointIndex) => ({
                index: keypointIndex, x: x * sx, y: y * sy, confidence,
            })) : undefined};
    });
    const points: LabelPoint[] = results.keypoints.flatMap((person, personIndex) => {
        const poseGroupId = poseGroupIds[personIndex];
        return person.points.flatMap(([x, y, confidence], index) => confidence >= .25 ? [{
            id: uuidv4(), labelId: labelFor(COCO_KEYPOINT_NAMES[index] || `keypoint_${index}`),
            point: {x: x * sx, y: y * sy}, isCreatedByAI: true, isVisible: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: null, confidence,
            poseGroupId, keypointIndex: index, annotationModel: modelName,
        }] : []);
    });
    if (labels.length !== state.labels.labels.length) store.dispatch(updateLabelNames(labels));
    const previousRects = results.task === 'pose'
        ? current.labelRects.filter(rect => !(rect.isCreatedByAI && rect.annotationModel === modelName))
        : current.labelRects;
    const previousPoints = results.task === 'pose'
        ? current.labelPoints.filter(point => !(point.isCreatedByAI && point.annotationModel === modelName))
        : current.labelPoints;
    const updated = {...current, labelRects: [...previousRects, ...rects],
        labelPoints: [...previousPoints, ...points]};
    store.dispatch(updateImageDataById(current.id, updated));
    if (state.video.isVideoMode) {
        EditorModel.latestImagesData = store.getState().labels.imagesData;
        if (EditorModel.playbackImageData?.id === image.id) EditorModel.playbackImageData = updated;
    }
    const aiState = store.getState().ai.imageAIStates.get(current.id);
    if (!aiState || !aiState.aiLabelsVisible) store.dispatch(toggleImageAILabelsVisibility(current.id));
    store.dispatch(updateSegmentationResults(DetectionAPIDetector.convertToSegmentationFormat(detectionResults), current.id));
    store.dispatch(addInferenceHistory(current.id, rects.length, true, 'detection'));
    if (state.labels.imagesData[state.labels.activeImageIndex]?.id === current.id) EditorActions.fullRender();
}

function removePreviousSegmentLabels(image: ImageData, modelName: string): void {
    const current = store.getState().labels.imagesData.find(item => item.id === image.id);
    if (!current) return;
    const labelRects = current.labelRects.filter(rect =>
        !(rect.isCreatedByAI && rect.annotationModel === modelName));
    const labelPolygons = current.labelPolygons.filter(polygon =>
        !(polygon.isCreatedByAI && polygon.extra?.browserSegmentationModel === modelName));
    if (labelRects.length === current.labelRects.length && labelPolygons.length === current.labelPolygons.length) return;
    const updated = {...current, labelRects, labelPolygons};
    store.dispatch(updateImageDataById(image.id, updated));
    if (store.getState().video.isVideoMode) {
        EditorModel.latestImagesData = store.getState().labels.imagesData;
        if (EditorModel.playbackImageData?.id === image.id) EditorModel.playbackImageData = updated;
    }
}

function removePreviousObbPolygons(image: ImageData, modelName: string): void {
    const current = store.getState().labels.imagesData.find(item => item.id === image.id);
    if (!current) return;
    const labelPolygons = current.labelPolygons.filter(polygon =>
        !(polygon.isCreatedByAI &&
            (polygon.extra?.obb as {modelName?: string} | undefined)?.modelName === modelName));
    if (labelPolygons.length === current.labelPolygons.length) return;
    const updated = {...current, labelPolygons};
    store.dispatch(updateImageDataById(image.id, updated));
    if (store.getState().video.isVideoMode) {
        EditorModel.latestImagesData = store.getState().labels.imagesData;
        if (EditorModel.playbackImageData?.id === image.id) EditorModel.playbackImageData = updated;
    }
}

async function preview(blob: Blob, results: Results): Promise<string> {
    const {annotate} = await import('@ultralytics/yolo');
    const canvas = document.createElement('canvas');
    await annotate(canvas, blob, results, {depthAlpha: BROWSER_DEPTH_VISUALIZATION.depthAlpha});
    return canvas.toDataURL('image/jpeg', .85);
}

async function depthOutcome(image: ImageData, prepared: {blob: Blob; sourceWidth: number; sourceHeight: number},
    results: BrowserTaskResult, modelName: string, assertCurrentImage: () => void): Promise<BrowserTaskOutcome> {
    const reportedRange = results.depth_range;
    const range: [number, number] | null = reportedRange?.length === 2 &&
        reportedRange.every(Number.isFinite) && reportedRange[0] <= reportedRange[1]
        ? reportedRange : null;
    const imagePreview = results.depthPreview
        ? await FileUtil.loadImageBase64(results.depthPreview) : await preview(prepared.blob, results);
    assertCurrentImage();
    const depth: DepthEstimate = {preview: imagePreview, modelName, range,
        sourceWidth: prepared.sourceWidth, sourceHeight: prepared.sourceHeight,
        resultWidth: results.width, resultHeight: results.height, speed: results.speed,
        depthSamples: results.depthSamples, executionProvider: results.depthExecutionProvider,
        visualization: BROWSER_DEPTH_VISUALIZATION};
    const current = store.getState().labels.imagesData.find(item => item.id === image.id);
    if (current) {
        const updated = {...current, depthEstimate: depth};
        store.dispatch(updateImageDataById(current.id, updated));
        if (store.getState().video.isVideoMode) {
            EditorModel.latestImagesData = store.getState().labels.imagesData;
            if (EditorModel.playbackImageData?.id === image.id) EditorModel.playbackImageData = updated;
        }
    }
    return createDepthPreview(depth);
}

export async function prepareDepthImage(blob: Blob): Promise<PreparedBrowserImage> {
    const {runBrowserYolo} = await import('../../demo/BrowserYoloClient');
    return runBrowserYolo({kind: 'prepare-depth', blob});
}

async function classifyDigit(image: ImageData, modelName: string, source: Blob, queueId: string | null,
    assertCurrentImage: () => ImageData): Promise<BrowserTaskOutcome> {
    const {runBrowserYolo} = await import('../../demo/BrowserYoloClient');
    const {classification: digitClassification, bounds} = await runBrowserYolo({kind: 'digit', blob: source});
    const current = assertCurrentImage();
    const digitAnnotation = queueId === MNIST160_EXAMPLE_ID && Boolean(bounds);
    let labelRects = current.labelRects;
    if (digitAnnotation && !labelRects.some(rect => rect.annotationModel === modelName)) {
        const existing = store.getState().labels.labels;
        const missing = mnistLabelNames(existing).filter(label => !existing.includes(label));
        const labels = [...existing, ...missing];
        if (missing.length) store.dispatch(updateLabelNames(labels));
        const name = String(digitClassification.digit);
        const label = labels.find(candidate => candidate.name === name);
        labelRects = [...labelRects, {...LabelUtil.createLabelRect(label.id, bounds),
            isCreatedByAI: true, confidence: digitClassification.confidence, annotationSource: 'ONNX Model Zoo',
            annotationModel: modelName, sourceClassId: digitClassification.digit, sourceClassName: name}];
        if (store.getState().ai.imageAIStates.get(current.id)?.aiLabelsVisible === false) {
            store.dispatch(toggleImageAILabelsVisibility(current.id));
        }
    }
    store.dispatch(updateImageDataById(image.id, {...current, labelRects, digitClassification}));
    if (digitAnnotation && store.getState().labels.imagesData[store.getState().labels.activeImageIndex]?.id === image.id) {
        store.dispatch(updateActiveLabelViewType(LabelType.RECT));
        store.dispatch(updateActiveLabelType(LabelType.RECT));
        EditorActions.fullRender();
    }
    return {title: 'MNIST-12', detail: '', digitClassification, digitAnnotation, outputCount: 1};
}

function applyObbResults(image: ImageData, modelName: string, results: Results,
    prepared: PreparedBrowserImage): BrowserTaskOutcome {
    removePreviousObbPolygons(image, modelName);
    if (results.obb.length > 0) {
        store.dispatch(updateActiveLabelViewType(LabelType.ALL));
        store.dispatch(updateActiveLabelType(LabelType.ALL));
        if (store.getState().ai.imageAIStates.get(image.id)?.segmentationLabelsVisible === false) {
            store.dispatch(toggleImageSegmentationLabelsVisibility(image.id));
        }
    }
    AISegmentationActions.applySingleResult(image, results.obb.map(box => {
        const polygon = obbCorners(box, prepared.scaleX, prepared.scaleY);
        const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
        return {info: {id: box.cls, name: box.name, confidence: box.conf},
            bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number],
            mask: polygon, extra: {obb: {classId: box.cls, trackId: box.id, modelName}}};
    }));
    return {title: `OBB：${results.obb.length} 个目标`, detail: '旋转框已显示在主画布并保存为四点多边形', outputCount: results.obb.length};
}

export async function runBrowserTask(image: ImageData, modelName: string,
    isCancelled: () => boolean = () => false, readPreparedDepth?: () => Promise<PreparedBrowserImage | null>,
    depthPipeline?: {onInferred: () => void; previous?: Promise<unknown>}): Promise<BrowserTaskOutcome> {
    const state = store.getState();
    const workspace = IndexedDBManager.getWorkspaceId();
    const queueId = state.queue.activeQueueItemId;
    const assertCurrentImage = () => {
        const latest = store.getState();
        const current = latest.labels.imagesData.find(item => item.id === image.id);
        if (isCancelled() || workspace !== IndexedDBManager.getWorkspaceId() || latest.queue.activeQueueItemId !== queueId ||
            latest.video.activeVideo?.id !== state.video.activeVideo?.id ||
            !current || current.isDeletedFrame || current.fileData !== image.fileData ||
            current.annotationClearRevision !== image.annotationClearRevision) {
            throw new Error('图片或工作任务已变更，请重新推理');
        }
        return current;
    };

    assertCurrentImage();
    const prefetchedDepth = await readPreparedDepth?.();
    const source = readPreparedDepth ? prefetchedDepth?.blob : await SmartAnnotationActions.resolveImageBlob(image);
    if (!source?.size) throw new Error('无法读取当前图片或视频帧');
    assertCurrentImage();

    if (modelName === BROWSER_DIGIT_MODEL) return classifyDigit(image, modelName, source, queueId, assertCurrentImage);
    const isDepth = BROWSER_TASK_MODELS.some(model => model.name === modelName && model.task === 'depth');
    const prepared = prefetchedDepth ?? await (isDepth ? prepareDepthImage(source) : prepareBrowserImage(source));
    assertCurrentImage();
    const {predictBrowserTask} = await import('../../demo/BrowserObjectDetector');
    const results = await predictBrowserTask(prepared.blob, modelName, depthPipeline?.onInferred);
    assertCurrentImage();
    if (results.task === 'obb') return applyObbResults(image, modelName, results, prepared);
    if (results.task === 'pose') {
        store.dispatch(updateActiveLabelViewType(LabelType.ALL));
        store.dispatch(updateActiveLabelType(LabelType.ALL));
        saveBoxesAndPose(image, results, modelName, prepared.scaleX, prepared.scaleY);
        return {title: `Pose：${results.boxes.length} 人`, detail: '检测框、关键点和骨架已显示在主画布', outputCount: results.boxes.length};
    }
    if (results.task === 'segment') {
        removePreviousSegmentLabels(image, modelName);
        const polygons = browserInstancePolygons(results, prepared.scaleX, prepared.scaleY).map(polygon => ({
            ...polygon, extra: {...polygon.extra, browserSegmentationModel: modelName},
        }));
        if (polygons.length > 0) {
            store.dispatch(updateActiveLabelViewType(LabelType.POLYGON));
            store.dispatch(updateActiveLabelType(LabelType.POLYGON));
            if (store.getState().ai.imageAIStates.get(image.id)?.segmentationLabelsVisible === false) {
                store.dispatch(toggleImageSegmentationLabelsVisibility(image.id));
            }
            AISegmentationActions.applySingleResult(image, polygons);
        }
        return {title: `分割：${polygons.length} 个目标`, outputCount: polygons.length, detail: polygons.length
            ? '已保存为可编辑的多边形标签' : '模型未返回可提取的实例轮廓'};
    }
    if (results.task === 'semantic') {
        const imagePreview = await preview(prepared.blob, results);
        assertCurrentImage();
        return {title: '语义分割', detail: '语义掩码预览，暂不写入独立标签', preview: imagePreview};
    }
    if (results.task === 'depth') {
        if (depthPipeline?.previous) await depthPipeline.previous;
        assertCurrentImage();
        return depthOutcome(image, prepared, results, modelName, assertCurrentImage);
    }
    throw new Error(`Unsupported browser task: ${results.task}`);
}
