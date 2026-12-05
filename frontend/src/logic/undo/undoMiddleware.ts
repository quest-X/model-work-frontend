import {Action as ReduxAction, Middleware} from 'redux';
import {isEqual} from 'lodash';
import {Action} from '../../store/Actions';
import {UndoStack, RestoreFlag, UndoSnapshot} from './UndoStack';
import {AppState} from '../../store';
import {ImageData, LabelsActionTypes} from '../../store/labels/types';
import {updateQueueItem} from '../../store/queue/actionCreators';

// Actions whose "before" state we want on the undo stack
const SNAPSHOT_ACTIONS = new Set<string>([
    Action.UPDATE_IMAGE_DATA_BY_ID,
    Action.UPDATE_IMAGES_DATA,
    Action.DELETE_IMAGE_BY_ID,
    Action.DELETE_SELECTED_IMAGES
]);

// Actions that change labels state and should refresh the cached clean snapshot
const LABEL_STATE_ACTIONS = new Set<string>([
    Action.UPDATE_IMAGE_DATA_BY_ID,
    Action.UPDATE_IMAGES_DATA,
    Action.ADD_IMAGES_DATA,
    Action.DELETE_IMAGE_BY_ID,
    Action.DELETE_SELECTED_IMAGES,
    Action.UPDATE_LABEL_NAMES
]);

const clone: <T>(value: T) => T = typeof globalThis.structuredClone === 'function'
    ? (v) => globalThis.structuredClone(v)
    : (v) => JSON.parse(JSON.stringify(v));

function cloneImageData(list: ImageData[]): ImageData[] {
    // File objects in fileData can't be structured-cloned reliably in all envs; preserve reference.
    return list.map(d => ({
        ...d,
        labelRects: clone(d.labelRects),
        labelPoints: clone(d.labelPoints),
        labelLines: clone(d.labelLines),
        labelPolygons: clone(d.labelPolygons),
        labelNameIds: [...d.labelNameIds]
    }));
}

// Throttle pixel-cache snapshots during playback; real edits must refresh immediately.
const SNAPSHOT_MIN_INTERVAL_MS = 300;

function takeSnapshot(state: AppState): UndoSnapshot {
    return {
        imagesData: cloneImageData(state.labels.imagesData),
        labels: [...state.labels.labels]
    };
}

const annotationContent = (image: ImageData) =>
    [image.labelRects, image.labelPoints, image.labelLines, image.labelPolygons,
        image.labelNameIds, image.depthEstimate, image.digitClassification, image.annotationClearRevision];

const sameUndoImage = (left: ImageData | undefined, right: ImageData): boolean =>
    Boolean(left && left.id === right.id && left.isSelected === right.isSelected &&
        Boolean(left.isDeletedFrame) === Boolean(right.isDeletedFrame) &&
        left.isVisitedByRoboflowAPI === right.isVisitedByRoboflowAPI &&
        isEqual(annotationContent(left), annotationContent(right)));

const changesUndoState = (action: LabelsActionTypes, snapshot: UndoSnapshot): boolean => {
    if (action.type === Action.UPDATE_IMAGE_DATA_BY_ID) {
        return !sameUndoImage(snapshot.imagesData.find(image => image.id === action.payload.id),
            action.payload.newImageData);
    }
    if (action.type === Action.UPDATE_IMAGES_DATA) {
        return Boolean(action.payload.inferenceResultsPatch) ||
            snapshot.imagesData.length !== action.payload.imageData.length ||
            action.payload.imageData.some((image, index) => !sameUndoImage(snapshot.imagesData[index], image));
    }
    if (action.type === Action.DELETE_SELECTED_IMAGES) return snapshot.imagesData.some(image =>
        !image.isDeletedFrame && (action.payload.imageId === undefined ? image.isSelected : image.id === action.payload.imageId));
    return SNAPSHOT_ACTIONS.has(action.type);
};

const editsQueueItem = (action: LabelsActionTypes, before: ImageData[], current: ImageData[],
    changed: boolean): boolean => {
    const changedAnnotations = (left: ImageData, right: ImageData) =>
        Boolean(left.isDeletedFrame) !== Boolean(right.isDeletedFrame) ||
        (changed && !isEqual(annotationContent(left), annotationContent(right)));

    if (action.type === Action.UPDATE_IMAGE_DATA_BY_ID) {
        const previous = before.find(image => image.id === action.payload.id);
        return Boolean(previous && changedAnnotations(previous, action.payload.newImageData));
    }
    if (action.type === Action.UPDATE_IMAGES_DATA) {
        if (action.payload.inferenceResultsPatch) return true;
        // Queue switches replace the whole image list. Only compare frames that belong to both states.
        const previousById = new Map(before.map(image => [image.id, image]));
        return action.payload.imageData.some(image => {
            const previous = previousById.get(image.id);
            return previous && changedAnnotations(previous, image);
        });
    }
    if (action.type === Action.DELETE_IMAGE_BY_ID) return current.some(image => image.id === action.payload.id);
    return action.type === Action.DELETE_SELECTED_IMAGES && changed;
};

export const undoMiddleware: Middleware<Record<string, never>, AppState> = store => {
    // Render engines mutate annotations before dispatch, so seed and retain a clean copy per store.
    let lastSnapshot = takeSnapshot(store.getState());
    let lastSnapshotTime = 0;
    return next => (action: ReduxAction) => {
        const restoring = RestoreFlag.get();
        const state = store.getState();
        const labelAction = action as LabelsActionTypes;
        const undoFromCurrent = labelAction.type === Action.UPDATE_IMAGES_DATA && labelAction.payload.undoFromCurrent;
        // Immutable batch edits can snapshot the live selection and frame files before writing.
        const mediaDelete = labelAction.type === Action.DELETE_SELECTED_IMAGES;
        const before = (undoFromCurrent || mediaDelete) && !restoring ? takeSnapshot(state) : lastSnapshot;
        const resultsPatch = labelAction.type === Action.UPDATE_IMAGES_DATA && labelAction.payload.inferenceResultsPatch;
        if (resultsPatch && !restoring) {
            before.inferenceResultsPatch = {
                byImage: new Map(Array.from(resultsPatch.byImage.keys(), imageId =>
                    [imageId, state.ai.imageSegmentationResults.get(imageId) ?? null])),
                latest: resultsPatch.latest === undefined ? undefined : state.ai.segmentationResults,
            };
        }
        const changed = action && changesUndoState(labelAction, before);
        const queueId = state.queue.activeQueueItemId;
        const edited = queueId && action && SNAPSHOT_ACTIONS.has(action.type) && editsQueueItem(
            labelAction, before.imagesData, state.labels.imagesData, changed);
        if (!restoring && changed) UndoStack.push(mediaDelete
            ? {...before, activeImageIndex: state.labels.activeImageIndex}
            : before);
        const result = next(action);
        if (action && LABEL_STATE_ACTIONS.has(action.type)) {
            const now = performance.now();
            if (restoring || changed || edited || action.type === Action.UPDATE_LABEL_NAMES ||
                action.type === Action.ADD_IMAGES_DATA || now - lastSnapshotTime >= SNAPSHOT_MIN_INTERVAL_MS) {
                lastSnapshot = takeSnapshot(store.getState());
                lastSnapshotTime = now;
            }
        }
        if (edited) store.dispatch(updateQueueItem(queueId, {lastEditedAt: Date.now()}));
        return result;
    };
};
