import {reportBrowserModelStage} from './BrowserModelStage';
import type {BrowserModelStage} from './BrowserModelStage';
import type {BrowserTaskResult, DepthPrediction} from './BrowserDepthModel';
import type {BrowserDigitResult} from './BrowserDigitClassifier';
import type {PreparedBrowserImage} from './BrowserImagePreparation';
import type {PredictOptions} from '@ultralytics/yolo';

export type BrowserYoloRequest =
    | {kind: 'encode-depth-frame'; bitmap: ImageBitmap}
    | {kind: 'prepare-depth'; blob: Blob}
    | {kind: 'depth'; blob: Blob; name: string; depthAlpha: number}
    | {kind: 'depth-inference'; blob: Blob; name: string}
    | {kind: 'render-depth'; blob: Blob; prediction: DepthPrediction; depthAlpha: number}
    | {kind: 'digit'; blob: Blob}
    | {kind: 'predict'; blob: Blob; name: string; task: string; options?: PredictOptions}
    | {kind: 'names'; name: string; task: string};

export type BrowserYoloResponse = BrowserTaskResult | DepthPrediction | PreparedBrowserImage | BrowserDigitResult | Blob | string[];

const workers: Partial<Record<'inference' | 'renderDepth' | 'prepareDepth', Worker>> = {};
let nextId = 0;
const pending = new Map<number, {
    worker: Worker; resolve: (result: BrowserYoloResponse) => void; reject: (error: Error) => void;
}>();

export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'names'}>): Promise<string[]>;
export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'depth' | 'predict' | 'render-depth'}>): Promise<BrowserTaskResult>;
export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'depth-inference'}>): Promise<DepthPrediction>;
export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'prepare-depth'}>): Promise<PreparedBrowserImage>;
export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'encode-depth-frame'}>): Promise<Blob>;
export function runBrowserYolo(request: Extract<BrowserYoloRequest, {kind: 'digit'}>): Promise<BrowserDigitResult>;
export function runBrowserYolo(request: BrowserYoloRequest): Promise<BrowserYoloResponse> {
    const slot = request.kind === 'render-depth' ? 'renderDepth'
        : request.kind === 'encode-depth-frame' || request.kind === 'prepare-depth'
            ? 'prepareDepth' : 'inference';
    const existing = workers[slot];
    const worker = existing ?? new Worker(new URL('./BrowserYolo.worker.ts', import.meta.url), {type: 'module'});
    if (!existing) {
        workers[slot] = worker;
        worker.onmessage = ({data}: MessageEvent<{
            id: number; stage?: BrowserModelStage; results?: BrowserYoloResponse; error?: string;
        }>) => {
            const request = pending.get(data.id);
            if (request?.worker !== worker) return;
            if (data.stage) {
                reportBrowserModelStage(data.stage);
                return;
            }
            pending.delete(data.id);
            if (data.results) request.resolve(data.results);
            else request.reject(new Error(data.error || 'Browser inference did not return a result'));
        };
        worker.onerror = () => {
            for (const [id, request] of pending) {
                if (request.worker !== worker) continue;
                pending.delete(id);
                request.reject(new Error('浏览器推理线程异常退出'));
            }
            worker.terminate();
            if (workers[slot] === worker) delete workers[slot];
        };
    }
    const id = ++nextId;
    return new Promise((resolve, reject) => {
        pending.set(id, {worker, resolve, reject});
        try {
            const transfer = request.kind === 'render-depth' ? [request.prediction.values.buffer]
                : request.kind === 'encode-depth-frame' ? [request.bitmap] : [];
            worker.postMessage({id, request}, transfer);
        } catch (error) {
            pending.delete(id);
            reject(error);
        }
    });
}
