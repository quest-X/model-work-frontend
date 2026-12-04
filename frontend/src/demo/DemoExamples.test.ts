import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {demoHistoryExamples, getDemoExampleThumbnail, loadDemoExample, openDemoExample, seedDemoExamples} from './DemoExamples';
import {DEMO_MODEL_SELECTED} from './DemoInferenceCatalog';
import {Action} from '../store/Actions';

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
    expect(demoHistoryExamples.some(item => item.id === 'demo-semantics')).toBe(false);
    expect(demoHistoryExamples.some(item => item.id === 'demo-classify')).toBe(false);
});

it('preserves an existing active task and loads history examples only on request', async () => {
    jest.mocked(store.getState).mockReturnValue({queue: {items: [], activeQueueItemId: 'user'}, labels: {imagesData: []}} as never);
    await seedDemoExamples();
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();
    const coco8 = demoHistoryExamples.find(sample => sample.name === 'coco8');
    if (!coco8) throw new Error('COCO8 example is missing');
    await openDemoExample(coco8);
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(expect.objectContaining({name: 'coco8'}), []);
    expect(global.fetch).toHaveBeenCalledTimes(9);
});

it('restores a fixed example name before reopening a previously renamed queue item', async () => {
    const sample = demoHistoryExamples.find(example => example.name === 'coco8-pose');
    if (!sample) throw new Error('COCO8 pose example is missing');
    const existing = {id: sample.id, name: 'mimi_4723_1', type: 'FOLDER', files: [],
        status: 'COMPLETED', uploadedAt: 1};
    jest.mocked(store.getState).mockReturnValue({
        queue: {items: [existing], activeQueueItemId: 'other'}, labels: {imagesData: []},
    } as never);

    await openDemoExample(sample);

    expect(store.dispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: Action.UPDATE_QUEUE_ITEM,
        payload: {itemId: sample.id, updates: {name: 'coco8-pose'}},
    }));
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(
        expect.objectContaining({id: sample.id, name: 'coco8-pose'}), []);
});

it('reports an unavailable asset', async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ok: false} as Response);
    await expect(loadDemoExample(demoHistoryExamples[0])).rejects.toThrow('示例素材无法加载');
});

it('does not restore a deleted starter item after the demo was seeded', async () => {
    localStorage.setItem('opensight:ultralytics-examples:v1', '1');
    await seedDemoExamples();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(store.dispatch).not.toHaveBeenCalled();
});

it('assigns different covers to overlapping COCO datasets', () => {
    const ids = ['demo-ultralytics-coco8', 'demo-ultralytics-coco8-pose',
        'demo-ultralytics-coco8-seg', 'demo-ultralytics-coco128'];
    const covers = ids.map(getDemoExampleThumbnail);
    expect(covers.every(Boolean)).toBe(true);
    expect(new Set(covers).size).toBe(ids.length);
    expect(covers[2]).toContain('000000000025.jpg');
    expect(covers[3]).toContain('000000000030.jpg');
});

it('selects the matching model when an example opens', async () => {
    const selected = jest.fn();
    window.addEventListener(DEMO_MODEL_SELECTED, selected);
    try {
        const dota = demoHistoryExamples.find(sample => sample.name === 'dota8');
        if (!dota) throw new Error('DOTA8 example is missing');
        await openDemoExample(dota);
        expect(selected).toHaveBeenCalledWith(expect.objectContaining({detail: 'yolo26n-obb.onnx'}));
    } finally {
        window.removeEventListener(DEMO_MODEL_SELECTED, selected);
    }
});
