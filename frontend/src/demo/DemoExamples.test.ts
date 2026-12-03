import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {QueueItemStatus, QueueItemType} from '../store/queue/types';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {seedDemoExamples} from './DemoExamples';

jest.mock('../index', () => ({store: {getState: jest.fn(), dispatch: jest.fn()}}));
jest.mock('../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));
jest.mock('../services/AutoSaveService', () => ({AutoSaveService: {saveCurrentState: jest.fn()}}));
jest.mock('../utils/LocalStorageManager', () => ({LocalStorageManager: {getLastSavedTime: jest.fn()}}));
jest.mock('./DemoMode', () => ({isDemoMode: true}));

const userItem = {
    id: 'user-video', name: 'my-video.mp4', type: QueueItemType.VIDEO,
    status: QueueItemStatus.COMPLETED, uploadedAt: 1,
};

const setup = (withUserFile: boolean) => {
    const state = {
        queue: {items: withUserFile ? [userItem] : [], activeQueueItemId: withUserFile ? userItem.id : null},
        labels: {imagesData: []},
    };
    (store.getState as jest.Mock).mockImplementation(() => state);
    (store.dispatch as unknown as jest.Mock).mockImplementation(action => {
        if (action.payload?.items) state.queue.items = action.payload.items;
    });
    return state;
};

beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        blob: async () => new Blob(['sample'], {type: 'image/webp'}),
    });
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReturnValueOnce(10).mockReturnValue(11);
});

it('appends examples after a restored user file without changing the active file', async () => {
    const state = setup(true);

    await seedDemoExamples();

    expect(state.queue.items.map(item => item.id)).toEqual([
        'user-video', 'demo-image-goose', 'demo-image-cat',
        'demo-image-dog', 'demo-image-bus', 'demo-image-cyclist',
    ]);
    expect(state.queue.activeQueueItemId).toBe('user-video');
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();
    expect(AutoSaveService.saveCurrentState).toHaveBeenCalledWith(true);
    expect(localStorage.getItem('opensight:demo-examples:v1')).toBe('1');

    await seedDemoExamples();
    expect(global.fetch).toHaveBeenCalledTimes(5);
});

it('opens the first example only in an empty workspace', async () => {
    setup(false);

    await seedDemoExamples();

    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-image-goose', file: expect.any(File)}), [],
    );
});

it('keeps the queue and seed marker untouched when an image fails to load', async () => {
    const state = setup(true);
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await expect(seedDemoExamples()).rejects.toThrow('offline');

    expect(state.queue.items).toEqual([userItem]);
    expect(localStorage.getItem('opensight:demo-examples:v1')).toBeNull();
});

it('retries the seed after an IndexedDB save fails', async () => {
    setup(false);
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReset().mockReturnValue(10);

    await seedDemoExamples();

    expect(localStorage.getItem('opensight:demo-examples:v1')).toBeNull();
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReset()
        .mockReturnValueOnce(10).mockReturnValue(11);
    await seedDemoExamples();
    expect(global.fetch).toHaveBeenCalledTimes(5);
    expect(AutoSaveService.saveCurrentState).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('opensight:demo-examples:v1')).toBe('1');
});
