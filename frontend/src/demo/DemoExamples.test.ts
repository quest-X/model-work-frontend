import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {demoHistoryExamples, getDemoExampleThumbnail, loadDemoExample, openDemoExample, seedDemoExamples} from './DemoExamples';
import {DEMO_MODEL_SELECTED} from './DemoInferenceCatalog';
import {Action} from '../store/Actions';
import {QueueItemStatus} from '../store/queue/types';
import {prepareBrowserSam} from './BrowserSamClient';

jest.mock('../index', () => ({store: {getState: jest.fn(), dispatch: jest.fn()}}));
jest.mock('../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));
jest.mock('../services/AutoSaveService', () => ({AutoSaveService: {saveCurrentState: jest.fn()}}));
jest.mock('../utils/IndexedDBManager', () => ({IndexedDBManager: {getWorkspaceId: jest.fn()}}));
jest.mock('./DemoMode', () => ({isDemoMode: true}));
jest.mock('./BrowserSamClient', () => ({prepareBrowserSam: jest.fn()}));

beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    jest.mocked(IndexedDBManager.getWorkspaceId).mockReturnValue('workspace');
    jest.mocked(store.getState).mockReturnValue({queue: {items: [], activeQueueItemId: null}, labels: {imagesData: []}} as never);
    jest.mocked(QueueActions.switchToQueueItem).mockImplementation(async item => {
        jest.mocked(store.getState).mockReturnValue({
            queue: {items: [{...item, status: QueueItemStatus.COMPLETED}], activeQueueItemId: item.id},
            labels: {imagesData: []},
        } as never);
    });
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
    expect(demoHistoryExamples.map(item => item.name)).toEqual([
        'coco8-pose', 'coco128', 'dota8', 'mnist160', 'Street scene · Depth estimation',
        'Pet photo · Point prompt', 'Inspection card · Text recognition',
        'MIMI_4723_1.MOV', 'airplane_5237590.mp4', 'cat_7429360.mp4',
        'cat_dog_9400102.mp4', 'dog_4166347.mp4',
    ]);
});

it('preserves an existing active task and loads history examples only on request', async () => {
    jest.mocked(store.getState).mockReturnValue({queue: {items: [], activeQueueItemId: 'user'}, labels: {imagesData: []}} as never);
    await seedDemoExamples();
    expect(QueueActions.switchToQueueItem).not.toHaveBeenCalled();
    const coco128 = demoHistoryExamples.find(sample => sample.name === 'coco128');
    if (!coco128) throw new Error('COCO128 example is missing');
    await openDemoExample(coco128);
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(expect.objectContaining({name: 'coco128'}), []);
    expect(global.fetch).toHaveBeenCalledTimes(129);
});

it('restores a fixed example name before reopening a previously renamed queue item', async () => {
    const sample = demoHistoryExamples.find(example => example.name === 'coco128');
    if (!sample) throw new Error('COCO128 example is missing');
    const existing = {id: sample.id, name: 'mimi_4723_1', type: 'FOLDER', files: [],
        status: 'COMPLETED', uploadedAt: 1};
    jest.mocked(store.getState).mockReturnValue({
        queue: {items: [existing], activeQueueItemId: 'other'}, labels: {imagesData: []},
    } as never);

    await openDemoExample(sample);

    expect(store.dispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: Action.UPDATE_QUEUE_ITEM,
        payload: {itemId: sample.id, updates: {name: 'coco128'}},
    }));
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(
        expect.objectContaining({id: sample.id, name: 'coco128'}), []);
    expect(store.dispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: Action.UPDATE_ACTIVE_LABEL_TYPE, payload: {activeLabelType: 'ALL'},
    }));
});

it('reports an unavailable asset', async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ok: false} as Response);
    await expect(loadDemoExample(demoHistoryExamples[0])).rejects.toThrow('示例素材无法加载');
});

it('reloads the starter video when the queue is empty despite the old seed marker', async () => {
    localStorage.setItem('opensight:ultralytics-examples:v1', '1');
    await seedDemoExamples();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-ultralytics-mimi'}), []);
});

it('opens an existing starter video when no queue item is active', async () => {
    const existing = {id: 'demo-ultralytics-mimi', name: 'MIMI_4723_1.MOV'};
    const selected = jest.fn();
    window.addEventListener(DEMO_MODEL_SELECTED, selected);
    jest.mocked(store.getState).mockReturnValue({
        queue: {items: [existing], activeQueueItemId: null}, labels: {imagesData: []},
    } as never);
    try {
        await seedDemoExamples();
        expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(existing, []);
        expect(selected).toHaveBeenCalledWith(expect.objectContaining({detail: 'yolo26n.onnx'}));
        expect(global.fetch).not.toHaveBeenCalled();
    } finally {
        window.removeEventListener(DEMO_MODEL_SELECTED, selected);
    }
});

it('uses the selected dataset cover', () => {
    const ids = ['demo-ultralytics-coco128', 'demo-ultralytics-dota8'];
    const covers = ids.map(getDemoExampleThumbnail);
    expect(covers.every(Boolean)).toBe(true);
    expect(new Set(covers).size).toBe(ids.length);
    expect(covers[0]).toContain('000000000030.jpg');
});

it('selects the matching model when an example opens', async () => {
    const selected = jest.fn();
    window.addEventListener(DEMO_MODEL_SELECTED, selected);
    try {
        const dota = demoHistoryExamples.find(sample => sample.name === 'dota8');
        if (!dota) throw new Error('DOTA8 example is missing');
        await openDemoExample(dota);
        expect(selected).toHaveBeenCalledWith(expect.objectContaining({detail: 'yolo26n-obb.onnx'}));
        expect(prepareBrowserSam).not.toHaveBeenCalled();
    } finally {
        window.removeEventListener(DEMO_MODEL_SELECTED, selected);
    }
});

it('starts SAM preparation on the opened pet photo without awaiting it', async () => {
    const sample = demoHistoryExamples.find(example => example.id === 'demo-sam-prompt');
    if (!sample) throw new Error('Pet photo example is missing');
    let resolvePreparation!: () => void;
    jest.mocked(prepareBrowserSam).mockImplementationOnce(() => new Promise(resolve => {resolvePreparation = resolve;}));
    await expect(openDemoExample(sample)).resolves.toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(prepareBrowserSam).toHaveBeenCalledWith(expect.objectContaining({name: 'cat.webp'}), true);
    resolvePreparation();
});
