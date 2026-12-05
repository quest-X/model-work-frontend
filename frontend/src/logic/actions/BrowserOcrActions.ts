import {v4 as uuidv4} from 'uuid';
import {store} from '../../index';
import {DetectionAPIDetector, DetectionResult} from '../../ai/DetectionAPIDetector';
import {LabelStatus} from '../../data/enums/LabelStatus';
import {ImageData} from '../../store/labels/types';
import {updateImageDataById, updateLabelNames} from '../../store/labels/actionCreators';
import {addInferenceHistory, toggleImageAILabelsVisibility, updateSegmentationResults} from '../../store/ai/actionCreators';
import {EditorModel} from '../../staticModels/EditorModel';
import {IndexedDBManager} from '../../utils/IndexedDBManager';
import {LabelUtil} from '../../utils/LabelUtil';
import {EditorActions} from './EditorActions';
import {SmartAnnotationActions} from './SmartAnnotationActions';

// eslint-disable-next-line complexity
export async function recognizeCurrentImage(image: ImageData, signal: AbortSignal): Promise<number> {
    const workspace = IndexedDBManager.getWorkspaceId();
    const initialState = store.getState();
    const frame = await SmartAnnotationActions.resolveImageBlob(image);
    if (!frame?.size) throw new Error('无法读取当前图片或视频帧');
    const {recognizeBrowserText} = await import('../../demo/BrowserOcr');
    const regions = await recognizeBrowserText(frame, signal);
    if (signal.aborted) return 0;

    const state = store.getState();
    const current = state.labels.imagesData.find(item => item.id === image.id);
    if (workspace !== IndexedDBManager.getWorkspaceId() ||
        state.queue.activeQueueItemId !== initialState.queue.activeQueueItemId ||
        state.video.activeVideo?.id !== initialState.video.activeVideo?.id ||
        !current || current.isDeletedFrame || current.fileData !== image.fileData ||
        current.annotationClearRevision !== image.annotationClearRevision) {
        throw new Error('图片或工作任务已变更，请重新推理');
    }

    const labels = [...state.labels.labels];
    const names = new Map(labels.map(label => [label.name, label]));
    const results: DetectionResult[] = regions.filter(region => region.text.trim()).map((region, index) => ({
        bbox: region.bbox,
        info: {id: index, name: region.text, confidence: region.confidence, modelSource: 'PaddleOCR',
            modelName: 'PP-OCRv5 Mobile'},
    }));
    const rects = results.map(result => {
        let label = names.get(result.info.name);
        if (!label) {
            label = LabelUtil.createLabelName(result.info.name);
            names.set(label.name, label);
            labels.push(label);
        }
        const [x1, y1, x2, y2] = result.bbox;
        return {
            id: uuidv4(), labelId: label.id, rect: {x: x1, y: y1, width: x2 - x1, height: y2 - y1},
            isCreatedByAI: true, isVisible: true, status: LabelStatus.ACCEPTED,
            suggestedLabel: null, confidence: result.info.confidence,
            annotationSource: 'PaddleOCR', annotationModel: 'PP-OCRv5 Mobile',
        };
    });

    if (labels.length !== state.labels.labels.length) store.dispatch(updateLabelNames(labels));
    const previousRects = current.labelRects.filter(rect =>
        !(rect.isCreatedByAI && rect.annotationModel === 'PP-OCRv5 Mobile'));
    const updated = {...current, labelRects: [...previousRects, ...rects]};
    store.dispatch(updateImageDataById(current.id, updated));
    if (state.video.isVideoMode) {
        EditorModel.latestImagesData = store.getState().labels.imagesData;
        if (state.labels.imagesData[state.labels.activeImageIndex]?.id === current.id) {
            EditorModel.playbackImageData = updated;
        }
    }
    const aiState = store.getState().ai.imageAIStates.get(current.id);
    if (!aiState || !aiState.aiLabelsVisible) store.dispatch(toggleImageAILabelsVisibility(current.id));
    store.dispatch(updateSegmentationResults(DetectionAPIDetector.convertToSegmentationFormat(results), current.id));
    store.dispatch(addInferenceHistory(current.id, results.length, true, 'detection'));
    if (state.labels.imagesData[state.labels.activeImageIndex]?.id === current.id) EditorActions.fullRender();
    return results.length;
}
