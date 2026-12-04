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

const imageCollectionId = 'demo-image-collection';
const ducksVideoId = 'demo-video-ducks';
const exampleNames = {
    [imageCollectionId]: ['示例 · 图片集', 'Demo · Image collection'],
    [ducksVideoId]: ['示例 · 鸭子视频', 'Demo · Ducks video'],
    'demo-image-goose': ['示例 · 大鹅', 'Demo · Goose'],
    'demo-image-cat': ['示例 · 猫', 'Demo · Cat'],
    'demo-image-dog': ['示例 · 狗', 'Demo · Dog'],
    'demo-image-bus': ['示例 · 巴士', 'Demo · Bus'],
    'demo-image-cyclist': ['示例 · 骑行者', 'Demo · Cyclist'],
} as const;

export const getDemoExampleName = (id: string, zh: boolean): string | undefined => {
    if (!Object.prototype.hasOwnProperty.call(exampleNames, id)) return undefined;
    return exampleNames[id as keyof typeof exampleNames][zh ? 0 : 1];
};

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

export const seedDemoExamples = async ({forCurrentQueue = false} = {}): Promise<void> => {
    if (!isDemoMode || (!forCurrentQueue && localStorage.getItem(seededKey) === '1')) return;
    const workspaceId = IndexedDBManager.getWorkspaceId();
    const old = store.getState().queue.items;
    const neededImages = !old.some(item => item.id === imageCollectionId);
    const neededVideo = !old.some(item => item.id === ducksVideoId);
    const fresh: QueueItem[] = [];
    if (neededImages) {
        const files = await Promise.all(images.map(([name, url]) => loadFile(url, `demo-${name}.webp`, 'image/webp')));
        fresh.push({id: imageCollectionId, name: exampleNames[imageCollectionId][0], type: QueueItemType.FOLDER,
            files, status: QueueItemStatus.PENDING, uploadedAt: Date.now(), thumbnail: images[0][1]});
    }
    if (neededVideo) {
        const file = await loadFile('/demo/examples/ducks.mp4', 'demo-ducks.mp4', 'video/mp4');
        fresh.push({id: ducksVideoId, name: exampleNames[ducksVideoId][0], type: QueueItemType.VIDEO,
            file, status: QueueItemStatus.PENDING, uploadedAt: Date.now(), thumbnail: '/demo/examples/ducks.png',
            extractionMetadata: {fps: 15, duration: 5, totalFrames: 75, width: 640, height: 480}});
    }
    if (workspaceId !== IndexedDBManager.getWorkspaceId()) return;
    const current = store.getState();
    const additions = fresh.filter(item => !current.queue.items.some(existing => existing.id === item.id));
    if (forCurrentQueue && !additions.length) return;
    const shouldOpenFirst = current.queue.items.length === 0 && !current.queue.activeQueueItemId &&
        current.labels.imagesData.length === 0;
    if (additions.length) store.dispatch(addQueueItems([...current.queue.items, ...additions]));
    if (!forCurrentQueue && shouldOpenFirst && additions.length) await QueueActions.switchToQueueItem(additions[0], []);
    await rememberSeedAfterSave();
};
