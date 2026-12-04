import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {QueueItem, QueueItemStatus, QueueItemType} from '../store/queue/types';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {seedDemoExamples} from './DemoExamples';

jest.mock('../index', () => ({store: {getState: jest.fn(), dispatch: jest.fn()}}));
jest.mock('../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));
jest.mock('../services/AutoSaveService', () => ({AutoSaveService: {saveCurrentState: jest.fn()}}));
jest.mock('../utils/IndexedDBManager', () => ({IndexedDBManager: {getWorkspaceId: jest.fn()}}));
jest.mock('../utils/LocalStorageManager', () => ({LocalStorageManager: {getLastSavedTime: jest.fn()}}));
jest.mock('./DemoMode', () => ({isDemoMode: true}));

const userItem = {
    id: 'user-video', name: 'my-video.mp4', type: QueueItemType.VIDEO,
    status: QueueItemStatus.COMPLETED, uploadedAt: 1,
};

const setup = (withUserFile: boolean) => {
    const state = {
        queue: {items: (withUserFile ? [userItem] : []) as QueueItem[], activeQueueItemId: withUserFile ? userItem.id : null},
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
    (IndexedDBManager.getWorkspaceId as jest.Mock).mockReturnValue('current-workspace');
    global.fetch = jest.fn().mockImplementation(async url => ({
        ok: true, blob: async () => new Blob(['sample'], {type: String(url).endsWith('.mp4') ? 'video/mp4' : 'image/webp'}),
    }));
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReturnValueOnce(10).mockReturnValue(11);
});

it('appends examples after a restored user file without changing the active file', async () => {
    const state = setup(true);

    await seedDemoExamples();

    expect(state.queue.items.map(item => item.id)).toEqual([
        'user-video', 'demo-image-collection', 'demo-video-ducks',
    ]);
    expect(state.queue.items[1].files).toHaveLength(5);
    expect(state.queue.items[2]).toEqual(expect.objectContaining({type: QueueItemType.VIDEO, file: expect.any(File)}));
    expect(state.queue.activeQueueItemId).toBe('user-video');
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();
    expect(AutoSaveService.saveCurrentState).toHaveBeenCalledWith(true);
    expect(localStorage.getItem('opensight:demo-examples:v2')).toBe('1');

    await seedDemoExamples();
    expect(global.fetch).toHaveBeenCalledTimes(6);
});

it('opens the first example only in an empty workspace', async () => {
    setup(false);

    await seedDemoExamples();

    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-image-collection', files: expect.arrayContaining([expect.any(File)])}), [],
    );
});

it('keeps the queue and seed marker untouched when an image fails to load', async () => {
    const state = setup(true);
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await expect(seedDemoExamples()).rejects.toThrow('offline');

    expect(state.queue.items).toEqual([userItem]);
    expect(localStorage.getItem('opensight:demo-examples:v2')).toBeNull();
});

it('retries the seed after an IndexedDB save fails', async () => {
    setup(false);
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReset().mockReturnValue(10);

    await seedDemoExamples();

    expect(localStorage.getItem('opensight:demo-examples:v2')).toBeNull();
    (LocalStorageManager.getLastSavedTime as jest.Mock).mockReset()
        .mockReturnValueOnce(10).mockReturnValue(11);
    await seedDemoExamples();
    expect(global.fetch).toHaveBeenCalledTimes(6);
    expect(AutoSaveService.saveCurrentState).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('opensight:demo-examples:v2')).toBe('1');
});

it('adds the new collection and video for existing v1 users without replacing old examples', async () => {
    const state = setup(true);
    const oldExample: QueueItem = {id: 'demo-image-cat', name: 'default-project', type: QueueItemType.IMAGE,
        status: QueueItemStatus.COMPLETED, uploadedAt: 1};
    state.queue.items.push(oldExample);
    localStorage.setItem('opensight:demo-examples:v1', '1');
    await seedDemoExamples();
    expect(state.queue.items).toEqual(expect.arrayContaining([oldExample,
        expect.objectContaining({id: 'demo-image-collection'}), expect.objectContaining({id: 'demo-video-ducks'})]));
    expect(state.queue.activeQueueItemId).toBe('user-video');
});

it('restores the same five images and video in a workspace after initial seeding elsewhere', async () => {
    const state = setup(true);
    localStorage.setItem('opensight:demo-examples:v2', '1');

    await seedDemoExamples();
    expect(state.queue.items).toEqual([userItem]);

    await seedDemoExamples({restoreToQueue: true});
    expect(state.queue.items[0]).toBe(userItem);
    expect(state.queue.items[1].files?.map(file => file.name)).toEqual([
        'demo-goose.webp', 'demo-cat.webp', 'demo-dog.webp', 'demo-bus.webp', 'demo-cyclist.webp',
    ]);
    expect(state.queue.items[2].file?.name).toBe('demo-ducks.mp4');
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();

    await seedDemoExamples({restoreToQueue: true});
    expect(state.queue.items).toHaveLength(3);
    expect(global.fetch).toHaveBeenCalledTimes(6);
    expect(AutoSaveService.saveCurrentState).toHaveBeenCalledTimes(1);
});

it('leaves the newly selected history workspace alone if it changes during loading', async () => {
    const state = setup(true);
    (IndexedDBManager.getWorkspaceId as jest.Mock).mockReturnValueOnce('previous-workspace');

    await expect(seedDemoExamples({restoreToQueue: true})).rejects.toThrow('workspace changed');

    expect(state.queue.items).toEqual([userItem]);
    expect(AutoSaveService.saveCurrentState).not.toHaveBeenCalled();
});
