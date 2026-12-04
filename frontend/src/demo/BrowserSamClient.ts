import {reportBrowserModelStage} from './BrowserModelStage';
import type {SegmentationResult} from '../ai/SegmentationAPIDetector';

type Prompt = {points?: [number, number][]; pointLabels?: number[]; bbox?: [number, number, number, number]};
type Pending = {resolve: (value: SegmentationResult[]) => void; reject: (error: Error) => void};

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

export function predictWithBrowserSam(blob: Blob, prompt: Prompt): Promise<SegmentationResult[]> {
    if (!worker) {
        worker = new Worker(new URL('./BrowserSam.worker.ts', import.meta.url), {type: 'module'});
        worker.onmessage = ({data}: MessageEvent) => {
            const request = pending.get(data.id);
            if (!request) return;
            if (data.stage) {
                reportBrowserModelStage(data.stage);
                return;
            }
            pending.delete(data.id);
            if (data.error) request.reject(new Error(data.error));
            else request.resolve(data.results);
        };
        worker.onerror = () => {
            for (const request of pending.values()) request.reject(new Error('浏览器 SAM 推理线程异常退出'));
            pending.clear();
            worker?.terminate();
            worker = undefined;
        };
    }
    const id = ++nextId;
    return new Promise((resolve, reject) => {
        pending.set(id, {resolve, reject});
        try {
            worker.postMessage({id, blob, prompt});
        } catch (error) {
            pending.delete(id);
            reject(error);
        }
    });
}
