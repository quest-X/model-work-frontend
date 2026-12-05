import {inferMetricDepth, predictMetricDepth, renderMetricDepth} from './BrowserDepthModel';
import type {BrowserModelStage} from './BrowserModelStage';
import type {BrowserYoloRequest, BrowserYoloResponse} from './BrowserYoloClient';
import {classifyBrowserDigit} from './BrowserDigitClassifier';
import {encodeBrowserDepthFrame, prepareBrowserImage} from './BrowserImagePreparation';
import type {YOLO} from '@ultralytics/yolo';

declare const OffscreenCanvas: new (width: number, height: number) => {
    getContext(type: '2d'): Pick<CanvasRenderingContext2D, 'drawImage'> | null;
    convertToBlob(options: {type: string; quality: number}): Promise<Blob>;
};

let queue = Promise.resolve();
const models = new Map<string, YOLO>();

async function loadDetector(name: string, task: string, reportStage: (stage: BrowserModelStage) => void): Promise<YOLO> {
    const cached = models.get(name);
    if (cached) return cached;
    reportStage('download');
    const [response, {YOLO}, {default: wasmUrl}] = await Promise.all([
        fetch(`/models/${name}`), import('@ultralytics/yolo'),
        import('@ultralytics/yolo/pkg/ultralytics_inference_web_bg.wasm?url'),
    ]);
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    reportStage('load');
    const model = await YOLO.load(await response.arrayBuffer(), {
        wasmUrl, ortBaseUrl: new URL('/models/ort/', self.location.origin), device: 'cpu',
    });
    if (model.task !== task || !Object.keys(model.names).length) {
        model.free();
        throw new Error(`${name} 模型缺少任务或类别信息 / model task or class metadata is missing`);
    }
    models.set(name, model);
    return model;
}

async function run(request: BrowserYoloRequest,
    reportStage: (stage: BrowserModelStage) => void): Promise<BrowserYoloResponse> {
    if (request.kind === 'encode-depth-frame') return encodeBrowserDepthFrame(request.bitmap);
    if (request.kind === 'prepare-depth') return prepareBrowserImage(request.blob);
    if (request.kind === 'digit') return classifyBrowserDigit(request.blob, reportStage);
    if (request.kind === 'depth') {
        return predictMetricDepth(request.blob, request.name, request.depthAlpha, reportStage);
    }
    if (request.kind === 'depth-inference') return inferMetricDepth(request.blob, request.name, reportStage);
    if (request.kind === 'render-depth') return renderMetricDepth(request.blob, request.depthAlpha, request.prediction);
    const model = await loadDetector(request.name, request.task, reportStage);
    if (request.kind === 'names') return Object.values(model.names);
    reportStage('infer');
    return model.predict(request.blob, request.options);
}

self.onmessage = ({data: {id, request}}: MessageEvent<{id: number; request: BrowserYoloRequest}>) => {
    queue = queue.then(async () => {
        try {
            const results = await run(request, stage => self.postMessage({id, stage}));
            const transfer = 'values' in results && results.values instanceof Float32Array ? [results.values.buffer]
                : 'depthSamples' in results && results.depthSamples ? [results.depthSamples.buffer] : [];
            self.postMessage({id, results}, {transfer});
        } catch (error) {
            self.postMessage({id, error: (error as Error).message || String(error)});
        }
    });
};
