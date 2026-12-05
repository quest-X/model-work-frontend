import {store} from '../index';
import {QueueActions} from '../logic/actions/QueueActions';
import {AutoSaveService} from '../services/AutoSaveService';
import {addQueueItem, updateQueueItem} from '../store/queue/actionCreators';
import {QueueItem, QueueItemStatus, QueueItemType} from '../store/queue/types';
import {IndexedDBManager} from '../utils/IndexedDBManager';
import {isDemoMode} from './DemoMode';
import {BROWSER_SAM_MODEL} from './BrowserSam';
import {DEMO_MODEL_SELECTED, MNIST160_EXAMPLE_ID, PET_PHOTO_EXAMPLE_ID,
    mnistLabelNames, recommendedDemoModel} from './DemoInferenceCatalog';
import {LabelType} from '../data/enums/LabelType';
import {updateActiveLabelType, updateActiveLabelViewType} from '../store/labels/actionCreators';
import samples from './UltralyticsSamples.json';

const historyExamples = samples.filter(({id}) =>
    id !== 'demo-semantics' && (!id.startsWith('demo-ultralytics-coco') ||
        id === 'demo-ultralytics-coco128' || id === 'demo-ultralytics-coco8-pose'));
export const demoHistoryExamples = [
    ...historyExamples.filter(({kind}) => kind === 'images'),
    ...historyExamples.filter(({kind}) => kind === 'video'),
];
type DemoExample = typeof samples[number];

const localizedNames: Record<string, [string, string]> = {
    'demo-semantics': ['街景 · 语义分割', 'Street scene · Semantic segmentation'],
    'demo-depth': ['街景', 'Street scene'],
    [PET_PHOTO_EXAMPLE_ID]: ['宠物照片', 'Pet photo'],
    'demo-ocr': ['设备检查卡', 'Inspection card'],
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

export async function loadDemoExample(sample: DemoExample): Promise<QueueItem> {
    const files = await Promise.all(sample.files.map(async path => {
        const response = await fetch(exampleUrl(path));
        if (!response.ok) throw new Error(`示例素材无法加载: ${path}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error(`示例素材为空: ${path}`);
        return new File([blob], path.split('/').pop(), {type: blob.type});
    }));
    return {
        id: sample.id, name: sample.name,
        ...(sample.id === MNIST160_EXAMPLE_ID && {labelNames: mnistLabelNames()}),
        type: sample.kind === 'video' ? QueueItemType.VIDEO : QueueItemType.FOLDER,
        ...(sample.kind === 'video' ? {file: files[0], extractionMetadata: sample.metadata} : {files}),
        status: QueueItemStatus.PENDING, uploadedAt: Date.now(),
        thumbnail: getDemoExampleThumbnail(sample.id),
    };
}

export async function openDemoExample(sample: DemoExample): Promise<boolean> {
    const workspace = IndexedDBManager.getWorkspaceId();
    const existing = store.getState().queue.items.find(item => item.id === sample.id);
    const item = existing ? {...existing, name: sample.name} : await loadDemoExample(sample);
    if (workspace !== IndexedDBManager.getWorkspaceId()) return false;
    if (!existing) store.dispatch(addQueueItem(item));
    else if (existing.name !== sample.name) store.dispatch(updateQueueItem(item.id, {name: sample.name}));
    await QueueActions.switchToQueueItem(item, store.getState().labels.imagesData);
    const queue = store.getState().queue;
    if (workspace !== IndexedDBManager.getWorkspaceId() || queue.activeQueueItemId !== item.id ||
        queue.items.find(candidate => candidate.id === item.id)?.status !== QueueItemStatus.COMPLETED) {
        return false;
    }
    if (sample.id === 'demo-ultralytics-coco128') {
        store.dispatch(updateActiveLabelType(LabelType.ALL));
        store.dispatch(updateActiveLabelViewType(LabelType.ALL));
    }
    const model = recommendedDemoModel(sample.id);
    if (model) window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: model}));
    const image = model === BROWSER_SAM_MODEL ? item.files?.[0] : undefined;
    if (image) {
        void import('./BrowserSamClient').then(async ({prepareBrowserSam}) => {
            if (workspace === IndexedDBManager.getWorkspaceId() && store.getState().queue.activeQueueItemId === item.id) {
                await prepareBrowserSam(image, item.id === PET_PHOTO_EXAMPLE_ID);
            }
        }).catch(() => { /* Foreground inference can retry preparation. */ });
    }
    return true;
}

export const seedDemoExamples = async (): Promise<void> => {
    if (!isDemoMode) return;
    const current = store.getState();
    const existing = current.queue.items.find(item => item.id === samples[0].id);
    if (existing) {
        if (!current.queue.activeQueueItemId && current.labels.imagesData.length === 0) {
            await QueueActions.switchToQueueItem(existing, []);
            const model = recommendedDemoModel(existing.id);
            if (model) window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: model}));
        }
        return;
    }
    const workspace = IndexedDBManager.getWorkspaceId();
    const item = await loadDemoExample(samples[0]);
    if (workspace !== IndexedDBManager.getWorkspaceId()) return;
    const latest = store.getState();
    if (latest.queue.items.some(candidate => candidate.id === item.id)) return;
    store.dispatch(addQueueItem(item));
    if (!latest.queue.activeQueueItemId && latest.labels.imagesData.length === 0) {
        await QueueActions.switchToQueueItem(item, []);
        const model = recommendedDemoModel(item.id);
        if (model) window.dispatchEvent(new CustomEvent(DEMO_MODEL_SELECTED, {detail: model}));
    }
    await AutoSaveService.saveCurrentState(true);
};
