import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {addQueueItems} from '../store/queue/actionCreators';
import {QueueItem, QueueItemStatus, QueueItemType} from '../store/queue/types';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {isDemoMode} from './DemoMode';

const seededKey = 'opensight:demo-examples:v2';
const images = [
    ['goose', '/demo/images/000001.webp'],
    ['cat', '/demo/examples/cat.webp'],
    ['dog', '/demo/examples/dog.webp'],
    ['bus', '/demo/examples/bus.webp'],
    ['cyclist', '/demo/examples/cyclist.webp'],
] as const;

const loadFile = async (url: string, name: string, type: string): Promise<File> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`示例素材不可用: ${url}`);
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith(type.split('/')[0] + '/')) throw new Error(`示例素材格式无效: ${url}`);
    return new File([blob], name, {type});
};

const rememberSeedAfterSave = async (): Promise<void> => {
    const previousSave = LocalStorageManager.getLastSavedTime();
    await AutoSaveService.saveCurrentState(true);
    if (LocalStorageManager.getLastSavedTime() > previousSave) localStorage.setItem(seededKey, '1');
};

export const seedDemoExamples = async ({restoreToQueue = false} = {}): Promise<void> => {
    if (!isDemoMode || (!restoreToQueue && localStorage.getItem(seededKey) === '1')) return;
    const workspaceId = IndexedDBManager.getWorkspaceId();
    const old = store.getState().queue.items;
    const neededImages = !old.some(item => item.id === 'demo-image-collection');
    const neededVideo = !old.some(item => item.id === 'demo-video-ducks');
    const fresh: QueueItem[] = [];
    if (neededImages) {
        const files = await Promise.all(images.map(([name, url]) => loadFile(url, `demo-${name}.webp`, 'image/webp')));
        fresh.push({id: 'demo-image-collection', name: '示例 · 图片集', type: QueueItemType.FOLDER,
            files, status: QueueItemStatus.PENDING, uploadedAt: Date.now(), thumbnail: images[0][1]});
    }
    if (neededVideo) {
        const file = await loadFile('/demo/examples/ducks.mp4', 'demo-ducks.mp4', 'video/mp4');
        fresh.push({id: 'demo-video-ducks', name: '示例 · 鸭子视频', type: QueueItemType.VIDEO,
            file, status: QueueItemStatus.PENDING, uploadedAt: Date.now(), thumbnail: '/demo/examples/ducks.png',
            extractionMetadata: {fps: 15, duration: 5, totalFrames: 75, width: 640, height: 480}});
    }
    if (workspaceId !== IndexedDBManager.getWorkspaceId()) {
        if (restoreToQueue) throw new Error('The active workspace changed');
        return;
    }
    const current = store.getState();
    const additions = fresh.filter(item => !current.queue.items.some(existing => existing.id === item.id));
    if (restoreToQueue && !additions.length) return;
    const shouldOpenFirst = current.queue.items.length === 0 && !current.queue.activeQueueItemId &&
        current.labels.imagesData.length === 0;
    if (additions.length) store.dispatch(addQueueItems([...current.queue.items, ...additions]));
    if (shouldOpenFirst && additions.length) await QueueActions.switchToQueueItem(additions[0], []);
    await rememberSeedAfterSave();
};
