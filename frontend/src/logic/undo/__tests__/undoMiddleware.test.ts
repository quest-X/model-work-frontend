import {applyMiddleware, createStore, Store} from 'redux';
import {rootReducer, AppState} from '../../../store';
import {updateVideoMode} from '../../../store/video/actionCreators';
import {RestoreFlag, UndoStack} from '../UndoStack';
import {undoMiddleware} from '../undoMiddleware';

let mockReduxStore: Store<AppState>;

jest.mock('../../../index', () => ({
    get store() {
        return mockReduxStore;
    },
}));

jest.mock('../../actions/EditorActions', () => ({
    EditorActions: {fullRender: jest.fn()},
}));

describe('undoMiddleware restore snapshots', () => {
    beforeEach(() => {
        UndoStack.clear();
        RestoreFlag.set(false);
    });

    afterEach(() => {
        UndoStack.clear();
        RestoreFlag.set(false);
        jest.restoreAllMocks();
    });

    it('passes a non-label action through to its reducer without changing the dispatch result', () => {
        const reduxStore = createStore(rootReducer, applyMiddleware(undoMiddleware));
        const action = updateVideoMode(true);
        expect(reduxStore.dispatch(action)).toBe(action);
        expect(reduxStore.getState().video.isVideoMode).toBe(true);
        expect(UndoStack.size()).toBe(0);
    });
});
