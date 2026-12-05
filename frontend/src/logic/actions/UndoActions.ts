import {store} from '../../index';
import {updateImageData, updateLabelNames, updateActiveLabelId, updateActiveImageIndex} from '../../store/labels/actionCreators';
import {UndoStack, RestoreFlag} from '../undo/UndoStack';
import {EditorActions} from './EditorActions';
import {EditorModel} from '../../staticModels/EditorModel';

export class UndoActions {
    public static canUndo(): boolean {
        return UndoStack.canUndo();
    }

    public static undo(): void {
        const snapshot = UndoStack.pop();
        if (!snapshot) return;
        RestoreFlag.set(true);
        try {
            store.dispatch(updateImageData(snapshot.imagesData, undefined, snapshot.inferenceResultsPatch));
            store.dispatch(updateLabelNames(snapshot.labels));
            if (snapshot.activeImageIndex !== undefined) store.dispatch(updateActiveImageIndex(snapshot.activeImageIndex));
            store.dispatch(updateActiveLabelId(null));
        } finally {
            RestoreFlag.set(false);
        }
        const {labels, video} = store.getState();
        if (video.isVideoMode) EditorModel.refreshVideoAnnotations(labels.imagesData);
        EditorActions.fullRender();
    }

    public static clear(): void {
        UndoStack.clear();
    }
}
