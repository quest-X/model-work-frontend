import {v4 as uuidv4} from 'uuid';
import type {Results} from '@ultralytics/yolo';
import {store} from '../../index';
import {DetectionAPIDetector, DetectionResult} from '../../ai/DetectionAPIDetector';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {ImageData, LabelName, LabelPoint, LabelRect} from '../../store/labels/types';
import {updateImageDataById, updateLabelNames} from '../../store/labels/actionCreators';
import {addInferenceHistory, toggleImageAILabelsVisibility, updateSegmentationResults} from '../../store/ai/actionCreators';
import {EditorModel} from '../../staticModels/EditorModel';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {LabelUtil} from '../../utils/LabelUtil';
import {BROWSER_MNIST_MODEL} from '../../demo/DemoInferenceCatalog';
import {AISegmentationActions} from './AISegmentationActions';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';

const keypointNames = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear', 'left_shoulder',
    'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist', 'left_hip',
    'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

export type BrowserTaskOutcome = {title: string; detail: string; preview?: string};

export function obbCorners(box: Results['obb'][number], scaleX = 1, scaleY = 1): [number, number][] {
    const cosine = Math.cos(box.angle), sine = Math.sin(box.angle);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
        const dx = sx * box.w / 2, dy = sy * box.h / 2;
        return [(box.x + dx * cosine - dy * sine) * scaleX,
            (box.y + dx * sine + dy * cosine) * scaleY];
    });
}

async function prepareImage(blob: Blob): Promise<{blob: Blob; scaleX: number; scaleY: number}> {
    const image = await createImageBitmap(blob);
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
    if (scale === 1) {
        image.close();
        return {blob, scaleX: 1, scaleY: 1};
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot resize image for browser inference');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const scaleX = image.width / canvas.width, scaleY = image.height / canvas.height;
    image.close();
    const resized = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
    if (!resized) throw new Error('Cannot encode image for browser inference');
    return {blob: resized, scaleX, scaleY};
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
    const rects: LabelRect[] = detectionResults.map(result => {
        const [x1, y1, x2, y2] = result.bbox;
        return {id: uuidv4(), labelId: labelFor(result.info.name),
            rect: {x: x1, y: y1, width: x2 - x1, height: y2 - y1},
            isCreatedByAI: true, isVisible: true, status: LabelStatus.ACCEPTED,
            suggestedLabel: null, confidence: result.info.confidence,
            annotationSource: 'Ultralytics', annotationModel: modelName};
    });
    const points: LabelPoint[] = results.keypoints.flatMap(person => {
        const poseGroupId = uuidv4();
        return person.points.flatMap(([x, y, confidence], index) => confidence >= .25 ? [{
            id: uuidv4(), labelId: labelFor(keypointNames[index] || `keypoint_${index}`),
            point: {x: x * sx, y: y * sy}, isCreatedByAI: true, isVisible: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: null, confidence,
            poseGroupId, keypointIndex: index, annotationModel: modelName,
        }] : []);
    });
    if (labels.length !== state.labels.labels.length) store.dispatch(updateLabelNames(labels));
    const updated = {...current, labelRects: [...current.labelRects, ...rects],
        labelPoints: [...current.labelPoints, ...points]};
    store.dispatch(updateImageDataById(current.id, updated));
    if (state.video.isVideoMode) {
        EditorModel.latestImagesData = store.getState().labels.imagesData;
        EditorModel.playbackImageData = updated;
    }
    const aiState = store.getState().ai.imageAIStates.get(current.id);
    if (!aiState || !aiState.aiLabelsVisible) store.dispatch(toggleImageAILabelsVisibility(current.id));
    store.dispatch(updateSegmentationResults(DetectionAPIDetector.convertToSegmentationFormat(detectionResults), current.id));
    store.dispatch(addInferenceHistory(current.id, rects.length, true, 'detection'));
    EditorActions.fullRender();
}

async function preview(blob: Blob, results: Results): Promise<string> {
    const {annotate} = await import('@ultralytics/yolo');
    const canvas = document.createElement('canvas');
    await annotate(canvas, blob, results, {depthAlpha: .65});
    return canvas.toDataURL('image/jpeg', .85);
}

async function digitPreview(blob: Blob): Promise<string> {
    const image = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 280;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot render MNIST image');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, 280, 280);
    image.close();
    return canvas.toDataURL('image/png');
}

export async function runBrowserTask(image: ImageData, modelName: string): Promise<BrowserTaskOutcome> {
    const state = store.getState();
    if (state.video.isVideoMode && state.video.activeVideo?.isPlaying) throw new Error('请先暂停视频再推理');
    const workspace = IndexedDBManager.getWorkspaceId();
    const queueId = state.queue.activeQueueItemId;
    const frameIndex = state.labels.activeImageIndex;
    const source = await SmartAnnotationActions.resolveImageBlob(image);
    if (!source?.size) throw new Error('无法读取当前图片或视频帧');

    const assertCurrentImage = () => {
        const latest = store.getState();
        if (workspace !== IndexedDBManager.getWorkspaceId() || latest.queue.activeQueueItemId !== queueId ||
            latest.labels.activeImageIndex !== frameIndex ||
            latest.labels.imagesData[frameIndex]?.id !== image.id) {
            throw new Error('图片或工作任务已变更，请重新推理');
        }
    };

    if (modelName === BROWSER_MNIST_MODEL) {
        const {classifyDigit} = await import('../../demo/BrowserMnist');
        const result = await classifyDigit(source);
        const imagePreview = await digitPreview(source);
        assertCurrentImage();
        return {title: `MNIST: ${result.digit}`, detail: `置信度 ${(result.confidence * 100).toFixed(1)}%`,
            preview: imagePreview};
    }

    const prepared = await prepareImage(source);
    const {predictBrowserTask} = await import('../../demo/BrowserObjectDetector');
    const results = await predictBrowserTask(prepared.blob, modelName);
    assertCurrentImage();
    if (results.task === 'obb') {
        const imagePreview = await preview(prepared.blob, results);
        assertCurrentImage();
        AISegmentationActions.applySingleResult(image, results.obb.map(box => {
            const polygon = obbCorners(box, prepared.scaleX, prepared.scaleY);
            const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
            return {info: {id: box.cls, name: box.name, confidence: box.conf},
                bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number],
                mask: polygon};
        }));
        return {title: `OBB：${results.obb.length} 个目标`, detail: '旋转框已保存为四点多边形',
            preview: imagePreview};
    }
    if (results.task === 'pose') {
        const imagePreview = await preview(prepared.blob, results);
        assertCurrentImage();
        saveBoxesAndPose(image, results, modelName, prepared.scaleX, prepared.scaleY);
        return {title: `Pose：${results.boxes.length} 人`, detail: '检测框和关键点已保存为标签；骨架连线见预览',
            preview: imagePreview};
    }
    if (results.task === 'segment') {
        const imagePreview = await preview(prepared.blob, results);
        assertCurrentImage();
        saveBoxesAndPose(image, results, modelName, prepared.scaleX, prepared.scaleY);
        return {title: `分割：${results.boxes.length} 个目标`, detail: '已保存检测框；彩色掩码为预览，暂不写入独立多边形',
            preview: imagePreview};
    }
    if (results.task === 'depth') {
        const range = results.depth_range;
        const imagePreview = await preview(prepared.blob, results);
        assertCurrentImage();
        return {title: '深度估计', detail: range ? `估计范围 ${range[0].toFixed(2)}–${range[1].toFixed(2)} 米` : '彩色深度图预览',
            preview: imagePreview};
    }
    throw new Error(`Unsupported browser task: ${results.task}`);
}
