import {
    QueueActionTypes,
    QueueItem,
    QueueState,
} from './types';
import { Action } from '../Actions';

const initialState: QueueState = {
    items: [],
    activeQueueItemId: null
};

const prependQueueItems = (incoming: QueueItem[], current: QueueItem[]): QueueItem[] => {
    const items = new Map<string, QueueItem>();
    const previous = new Map(current.map(item => [item.id, item]));
    for (const item of incoming) {
        items.set(item.id, {...item, labelNames: item.labelNames ?? previous.get(item.id)?.labelNames});
    }
    for (const item of current) {
        if (!items.has(item.id)) items.set(item.id, item);
    }
    return Array.from(items.values());
};

export function queueReducer(
    state = initialState,
    action: QueueActionTypes
): QueueState {
    switch (action.type) {
        case Action.ADD_QUEUE_ITEM: {
            // Add to the beginning of the array (newest first)
            return {
                ...state,
                items: prependQueueItems([action.payload.item], state.items)
            };
        }
        case Action.ADD_QUEUE_ITEMS: {
            // Add all items to the beginning (newest first)
            return {
                ...state,
                items: prependQueueItems(action.payload.items, state.items)
            };
        }
        case Action.REMOVE_QUEUE_ITEM: {
            return {
                ...state,
                items: state.items.filter(item => item.id !== action.payload.itemId),
                activeQueueItemId: state.activeQueueItemId === action.payload.itemId 
                    ? null 
                    : state.activeQueueItemId
            };
        }
        case Action.UPDATE_QUEUE_ITEM: {
            return {
                ...state,
                items: state.items.map(item =>
                    item.id === action.payload.itemId
                        ? { ...item, ...action.payload.updates }
                        : item
                )
            };
        }
        case Action.SET_ACTIVE_QUEUE_ITEM: {
            return {
                ...state,
                activeQueueItemId: action.payload.itemId
            };
        }
        case Action.CLEAR_QUEUE: {
            return initialState;
        }
        default:
            return state;
    }
}
