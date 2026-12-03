import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {addQueueItems} from '../store/queue/actionCreators';
import {QueueItem, QueueItemStatus, QueueItemType} from '../store/queue/types';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {isDemoMode} from './DemoMode';

const seededKey = 'opensight:demo-examples:v1';

const examples = [
    {id: 'demo-image-goose', name: '示例 · 大鹅', url: '/demo/images/000001.webp'},
    {id: 'demo-image-cat', name: '示例 · 猫', url: '/demo/examples/cat.webp'},
    {id: 'demo-image-dog', name: '示例 · 狗', url: '/demo/examples/dog.webp'},
    {id: 'demo-image-bus', name: '示例 · 巴士', url: '/demo/examples/bus.webp'},
    {id: 'demo-image-cyclist', name: '示例 · 骑行者', url: '/demo/examples/cyclist.webp'},
] as const;

const loadExample = async (example: typeof examples[number]): Promise<QueueItem> => {
    const response = await fetch(example.url);
    if (!response.ok) throw new Error(`示例图片不可用: ${example.url}`);
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size === 0) {
        throw new Error(`示例图片格式无效: ${example.url}`);
    }
    const file = new File([blob], `${example.id}.webp`, {type: 'image/webp'});
    return {
        id: example.id,
        name: example.name,
        type: QueueItemType.IMAGE,
        file,
        status: QueueItemStatus.PENDING,
        uploadedAt: Date.now(),
        thumbnail: example.url,
    };
};

const rememberSeedAfterSave = async (): Promise<void> => {
    const previousSave = LocalStorageManager.getLastSavedTime();
    await AutoSaveService.saveCurrentState(true);
    // AutoSaveService keeps the previous snapshot when IndexedDB rejects a
    // write. Only remember the one-time seed after a durable save advances.
    if (LocalStorageManager.getLastSavedTime() > previousSave) {
        localStorage.setItem(seededKey, '1');
    }
};

export const seedDemoExamples = async (): Promise<void> => {
    if (!isDemoMode || localStorage.getItem(seededKey) === '1') return;

    const existingIds = new Set(store.getState().queue.items.map(item => item.id));
    const missing = examples.filter(example => !existingIds.has(example.id));
    if (missing.length === 0) {
        await rememberSeedAfterSave();
        return;
    }

    const loaded = await Promise.all(missing.map(loadExample));
    // An import may finish while the static examples are downloading. Keep its
    // queue order and active file, and append the examples after user content.
    const current = store.getState();
    const fresh = loaded.filter(item => !current.queue.items.some(existing => existing.id === item.id));
    if (fresh.length === 0) return;
    const shouldOpenFirst = current.queue.items.length === 0 && !current.queue.activeQueueItemId &&
        current.labels.imagesData.length === 0;
    store.dispatch(addQueueItems([...current.queue.items, ...fresh]));
    if (shouldOpenFirst) {
        await QueueActions.switchToQueueItem(fresh[0], []);
    }
    await rememberSeedAfterSave();
};
