import {Action as ReduxAction, Middleware} from 'redux';
import {isEqual} from 'lodash';
import {Action} from '../../store/Actions';
import {UndoStack, RestoreFlag, UndoSnapshot} from './UndoStack';
import {AppState} from '../../store';
import {ImageData, LabelsActionTypes} from '../../store/labels/types';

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

const sameUndoImage = (left: ImageData | undefined, right: ImageData): boolean =>
    Boolean(left && isEqual(
        [left.id, left.labelRects, left.labelPoints, left.labelLines, left.labelPolygons,
            left.labelNameIds, left.isSelected, left.isVisitedByRoboflowAPI],
        [right.id, right.labelRects, right.labelPoints, right.labelLines, right.labelPolygons,
            right.labelNameIds, right.isSelected, right.isVisitedByRoboflowAPI],
    ));

const changesUndoState = (action: LabelsActionTypes, snapshot: UndoSnapshot): boolean => {
    if (action.type === Action.UPDATE_IMAGE_DATA_BY_ID) {
        return !sameUndoImage(snapshot.imagesData.find(image => image.id === action.payload.id),
            action.payload.newImageData);
    }
    if (action.type === Action.UPDATE_IMAGES_DATA) {
        return snapshot.imagesData.length !== action.payload.imageData.length ||
            action.payload.imageData.some((image, index) => !sameUndoImage(snapshot.imagesData[index], image));
    }
    return SNAPSHOT_ACTIONS.has(action.type);
};

export const undoMiddleware: Middleware<Record<string, never>, AppState> = store => {
    // Render engines mutate annotations before dispatch, so seed and retain a clean copy per store.
    let lastSnapshot = takeSnapshot(store.getState());
    let lastSnapshotTime = 0;
    return next => (action: ReduxAction) => {
        const restoring = RestoreFlag.get();
        const changed = action && changesUndoState(action as LabelsActionTypes, lastSnapshot);
        if (!restoring && changed) UndoStack.push(lastSnapshot);
        const result = next(action);
        if (action && LABEL_STATE_ACTIONS.has(action.type)) {
            const now = performance.now();
            if (restoring || changed || action.type === Action.UPDATE_LABEL_NAMES ||
                action.type === Action.ADD_IMAGES_DATA || now - lastSnapshotTime >= SNAPSHOT_MIN_INTERVAL_MS) {
                lastSnapshot = takeSnapshot(store.getState());
                lastSnapshotTime = now;
            }
        }
        return result;
    };
};
