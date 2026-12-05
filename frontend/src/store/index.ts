import {AnyAction, combineReducers} from 'redux';
import {Action} from './Actions';
import {labelsReducer} from './labels/reducer';
import {generalReducer} from './general/reducer';
import {aiReducer} from './ai/reducer';
import {notificationsReducer} from './notifications/reducer';
import {aiModelsReducer} from './aimodels/reducer';
import {videoReducer} from './video/reducer';
import {queueReducer} from './queue/reducer';
import {tasksReducer} from './tasks/reducer';

const appReducer = combineReducers({
    general: generalReducer,
    labels: labelsReducer,
    ai: aiReducer,
    notifications: notificationsReducer,
    aimodels: aiModelsReducer,
    video: videoReducer,
    queue: queueReducer,
    tasks: tasksReducer,
});

export type AppState = ReturnType<typeof appReducer>;

export const rootReducer = (state: AppState | undefined, action: AnyAction): AppState => {
    if (state && action.type === Action.RESET_ANNOTATION_PROJECT) {
        const empty = appReducer(undefined, {type: Action.CLEAR_QUEUE});
        state = {...state, labels: empty.labels, video: empty.video, queue: empty.queue,
            ai: {...state.ai, segmentationResults: [], imageSegmentationResults: new Map(),
                isFullImageInferenceInProgress: false}};
    }
    const next = appReducer(state, action);
    const currentId = next.queue.activeQueueItemId;
    const previousId = state?.queue.activeQueueItemId ?? null;
    if (previousId !== currentId) {
        const item = next.queue.items.find(item => item.id === currentId);
        if (item || !currentId) {
            return {...next, labels: {...next.labels, labels: item?.labelNames ?? [],
                activeLabelNameId: null, activeLabelId: null, selectedLabelIds: [], highlightedLabelId: null}};
        }
    }
    if (action.type === Action.UPDATE_LABEL_NAMES && currentId) {
        const items = next.queue.items.map(item => item.id === currentId
            ? {...item, labelNames: next.labels.labels}
            : item);
        return {...next, queue: {...next.queue, items}};
    }
    return next;
};
