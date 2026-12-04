import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {addQueueItem, updateQueueItem} from '../store/queue/actionCreators';
import {QueueItem, QueueItemStatus, QueueItemType} from '../store/queue/types';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {isDemoMode} from './DemoMode';
import {DEMO_MODEL_SELECTED, recommendedDemoModel} from './DemoInferenceCatalog';
import samples from './UltralyticsSamples.json';

const seededKey = 'opensight:ultralytics-examples:v1';
export const demoHistoryExamples = samples.filter(sample => sample.id !== 'demo-semantics');

const localizedNames: Record<string, [string, string]> = {
    'demo-semantics': ['街景 · 语义分割', 'Street scene · Semantic segmentation'],
    'demo-depth': ['街景 · 深度估计', 'Street scene · Depth estimation'],
    'demo-sam-prompt': ['宠物照片 · 点提示分割', 'Pet photo · Point prompt'],
    'demo-ocr': ['设备检查卡 · 文字识别', 'Inspection card · Text recognition'],
    'demo-image-collection': ['示例 · 图片集', 'Demo · Image collection'],
    'demo-video-ducks': ['示例 · 鸭子视频', 'Demo · Ducks video'],
    'demo-image-goose': ['示例 · 大鹅', 'Demo · Goose'],
    'demo-image-cat': ['示例 · 猫', 'Demo · Cat'],
    'demo-image-dog': ['示例 · 狗', 'Demo · Dog'],
    'demo-image-bus': ['示例 · 巴士', 'Demo · Bus'],
    'demo-image-cyclist': ['示例 · 骑行者', 'Demo · Cyclist'],
};

export const getDemoExampleName = (id: string, zh: boolean): string | undefined =>
    localizedNames[id]?.[zh ? 0 : 1] || samples.find(sample => sample.id === id)?.name;

const exampleUrl = (path: string): string => path.startsWith('/demo/') ? path : `/demo/ultralytics/${path}`;

export const getDemoExampleThumbnail = (id: string): string | undefined => {
    const sample = samples.find(entry => entry.id === id);
    if (!sample) return undefined;
    const path = sample.kind === 'video' ? sample.files[0].replace(/\.mp4$/i, '.jpg') : sample.cover || sample.files[0];
    return exampleUrl(path);
};

export async function loadDemoExample(sample: typeof samples[number]): Promise<QueueItem> {
    const files = await Promise.all(sample.files.map(async path => {
        const response = await fetch(exampleUrl(path));
        if (!response.ok) throw new Error(`示例素材无法加载: ${path}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error(`示例素材为空: ${path}`);
        return new File([blob], path.split('/').pop(), {type: blob.type});
    }));
    return {
        id: sample.id, name: sample.name,
        type: sample.kind === 'video' ? QueueItemType.VIDEO : QueueItemType.FOLDER,
        ...(sample.kind === 'video' ? {file: files[0], extractionMetadata: sample.metadata} : {files}),
        status: QueueItemStatus.PENDING, uploadedAt: Date.now(),
        thumbnail: getDemoExampleThumbnail(sample.id),
    };
}

export async function openDemoExample(sample: typeof samples[number]): Promise<void> {
    const workspace = IndexedDBManager.getWorkspaceId();
    const existing = store.getState().queue.items.find(item => item.id === sample.id);
    const item = existing ? {...existing, name: sample.name} : await loadDemoExample(sample);
    if (workspace !== IndexedDBManager.getWorkspaceId()) return;
    if (!existing) store.dispatch(addQueueItem(item));
    else if (existing.name !== sample.name) store.dispatch(updateQueueItem(item.id, {name: sample.name}));
    await QueueActions.switchToQueueItem(item, store.getState().labels.imagesData);
    const model = recommendedDemoModel(sample.id);
    if (model) window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: model}));
}

export const seedDemoExamples = async (): Promise<void> => {
    if (!isDemoMode) return;
    const current = store.getState();
    if (current.queue.items.some(item => item.id === samples[0].id)) return;
    if (localStorage.getItem(seededKey) === '1') return;
    const workspace = IndexedDBManager.getWorkspaceId();
    const item = await loadDemoExample(samples[0]);
    if (workspace !== IndexedDBManager.getWorkspaceId()) return;
    const latest = store.getState();
    if (latest.queue.items.some(candidate => candidate.id === item.id)) return;
    store.dispatch(addQueueItem(item));
    if (!latest.queue.activeQueueItemId && latest.labels.imagesData.length === 0) {
        await QueueActions.switchToQueueItem(item, []);
    }
    const previousSave = LocalStorageManager.getLastSavedTime();
    await AutoSaveService.saveCurrentState(true);
    if (LocalStorageManager.getLastSavedTime() > previousSave) localStorage.setItem(seededKey, '1');
};
