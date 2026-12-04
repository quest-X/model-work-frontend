import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {demoHistoryExamples, loadDemoExample, openDemoExample, seedDemoExamples} from './DemoExamples';

jest.mock('../index', () => ({store: {getState: jest.fn(), dispatch: jest.fn()}}));
jest.mock('../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));
jest.mock('../services/AutoSaveService', () => ({AutoSaveService: {saveCurrentState: jest.fn()}}));
jest.mock('../utils/IndexedDBManager', () => ({IndexedDBManager: {getWorkspaceId: jest.fn()}}));
jest.mock('../utils/LocalStorageManager', () => ({LocalStorageManager: {getLastSavedTime: jest.fn()}}));
jest.mock('./DemoMode', () => ({isDemoMode: true}));

beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    jest.mocked(IndexedDBManager.getWorkspaceId).mockReturnValue('workspace');
    jest.mocked(store.getState).mockReturnValue({queue: {items: [], activeQueueItemId: null}, labels: {imagesData: []}} as never);
    jest.mocked(LocalStorageManager.getLastSavedTime).mockReturnValueOnce(1).mockReturnValue(2);
    global.fetch = jest.fn().mockResolvedValue({ok: true, blob: async () => new Blob(['data'], {type: 'video/mp4'})});
});

it('opens MIMI in a new workspace and keeps the other examples in history', async () => {
    await seedDemoExamples();
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(expect.objectContaining({
        name: 'MIMI_4723_1.MOV', extractionMetadata: expect.objectContaining({totalFrames: 110}),
        file: expect.objectContaining({name: 'MIMI_4723_1.mp4'}),
        thumbnail: '/demo/ultralytics/MIMI_4723_1.jpg',
    }), []);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(demoHistoryExamples.map(item => item.name)).toEqual(expect.arrayContaining([
        'coco8', 'coco8-pose', 'airplane_5237590.mp4', 'cat_dog_9400102.mp4',
    ]));
});

it('preserves an existing active task and loads history examples only on request', async () => {
    jest.mocked(store.getState).mockReturnValue({queue: {items: [], activeQueueItemId: 'user'}, labels: {imagesData: []}} as never);
    await seedDemoExamples();
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();
    await openDemoExample(demoHistoryExamples[0]);
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(expect.objectContaining({name: 'coco8'}), []);
    expect(global.fetch).toHaveBeenCalledTimes(9);
});

it('reports an unavailable asset', async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ok: false} as Response);
    await expect(loadDemoExample(demoHistoryExamples[0])).rejects.toThrow('示例素材无法加载');
});
