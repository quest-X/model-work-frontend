import {BrowserModelStage, reportBrowserModelStage} from './BrowserModelStage';
import type {BrowserSamPrompt} from './BrowserSam';
import type {SegmentationResult} from '../ai/SegmentationAPIDetector';

type Pending = {resolve: (value: SegmentationResult[]) => void; reject: (error: Error) => void; preparing: boolean};

let worker: Worker | undefined;
let nextId = 0;
let preparationStage: BrowserModelStage | undefined;
const pending = new Map<number, Pending>();
let inactivityTimer: ReturnType<typeof setTimeout> | undefined;
const SAM_INACTIVITY_TIMEOUT_MS = 120_000;

function resetWorker(message: string): void {
    clearTimeout(inactivityTimer);
    for (const request of pending.values()) request.reject(new Error(message));
    pending.clear();
    preparationStage = undefined;
    worker?.terminate();
    worker = undefined;
}

function watchWorker(): void {
    clearTimeout(inactivityTimer);
    if (pending.size) {
        inactivityTimer = setTimeout(() => resetWorker('SAM ViT-B 响应超时，请重新推理'), SAM_INACTIVITY_TIMEOUT_MS);
    }
}

function requestBrowserSam(blob: Blob, preferWebGpu: boolean, prompt?: BrowserSamPrompt): Promise<SegmentationResult[]> {
    if (!worker) {
        worker = new Worker(new URL('./BrowserSam.worker.ts', import.meta.url), {type: 'module'});
        worker.onmessage = ({data}: MessageEvent) => {
            const request = pending.get(data.id);
            if (!request) return;
            if (data.stage) {
                watchWorker();
                if (request.preparing) {
                    preparationStage = data.stage;
                    if (![...pending.values()].some(item => !item.preparing)) return;
                }
                reportBrowserModelStage(data.stage);
                return;
            }
            pending.delete(data.id);
            watchWorker();
            if (request.preparing) preparationStage = undefined;
            if (data.error) request.reject(new Error(data.error));
            else request.resolve(data.results);
        };
        worker.onerror = () => resetWorker('浏览器 SAM 推理线程异常退出');
        worker.onmessageerror = () => resetWorker('无法读取 SAM 推理结果，请重新推理');
    }
    const id = ++nextId;
    return new Promise((resolve, reject) => {
        pending.set(id, {resolve, reject, preparing: !prompt});
        try {
            worker.postMessage({id, blob, prompt, preferWebGpu});
            watchWorker();
            if (prompt && preparationStage) reportBrowserModelStage(preparationStage);
        } catch (error) {
            pending.delete(id);
            watchWorker();
            reject(error);
        }
    });
}

export async function prepareBrowserSam(blob: Blob, preferWebGpu = false): Promise<void> {
    await requestBrowserSam(blob, preferWebGpu);
}

export function predictWithBrowserSam(blob: Blob, prompt: BrowserSamPrompt, preferWebGpu = false): Promise<SegmentationResult[]> {
    return requestBrowserSam(blob, preferWebGpu, prompt);
}
