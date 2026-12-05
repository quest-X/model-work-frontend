import {INotification, NotificationsActionType, NotificationsState} from './types';
import {Action} from '../Actions';

const initialState: NotificationsState = {
    queue: []
}

export function notificationsReducer(
    state = initialState,
    action: NotificationsActionType
): NotificationsState {
    switch (action.type) {
        case Action.SUBMIT_NEW_NOTIFICATION: {
            // Let each model's result finish displaying before the next notification takes its place.
            const pendingResults = state.queue.filter(notification =>
                (notification.modelCount ?? 0) > 1 && !notification.isInferenceProgress);
            return {
                ...state,
                queue: [...pendingResults, action.payload.notification]
            }
        }
        case Action.DELETE_NOTIFICATION_BY_ID: {
            return {
                ...state,
                queue: state.queue
                    .filter((message: INotification) => message.id !== action.payload.id)
            }
        }
        case Action.UPDATE_NOTIFICATION_BY_ID: {
            return {
                ...state,
                queue: state.queue.map((notification: INotification) =>
                    notification.id === action.payload.id 
                        ? action.payload.notification 
                        : notification
                )
            }
        }
        default:
            return state;
    }
}
