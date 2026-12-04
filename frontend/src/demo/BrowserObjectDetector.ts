import type {YOLO, Results} from '@ultralytics/yolo';
import type {DetectionResult, InferenceParams} from '../ai/DetectionAPIDetector';

import {reportBrowserModelStage} from './BrowserModelStage';

export const BROWSER_DETECTION_MODEL = 'yolo26n.onnx';
export const BROWSER_DETECTION_MODELS = ['yolo26n.onnx'] as const;
export const BROWSER_TASK_MODELS = [
    {name: 'yolo26n-seg.onnx', task: 'segment' as const},
    {name: 'yolo26n-sem.onnx', task: 'semantic' as const},
    {name: 'yolo26n-depth.onnx', task: 'depth' as const},
    {name: 'yolo26n-cls.onnx', task: 'classify' as const},
    {name: 'yolo26n-pose.onnx', task: 'pose' as const},
    {name: 'yolo26n-obb.onnx', task: 'obb' as const},
];
export const BROWSER_DEPTH_VISUALIZATION = {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65} as const;
let selectedModel: string = BROWSER_DETECTION_MODEL;
export const getBrowserDetector = (): string => selectedModel;

const modelPromises = new Map<string, Promise<YOLO>>();

export const selectBrowserDetector = (name: string): void => {
    if (!BROWSER_DETECTION_MODELS.some(model => model === name)) throw new Error('Unsupported browser model');
    selectedModel = name;
};

const loadDetector = (name: string): Promise<YOLO> => {
    const expectedTask = BROWSER_DETECTION_MODELS.some(model => model === name)
        ? 'detect' : BROWSER_TASK_MODELS.find(model => model.name === name)?.task;
    if (!expectedTask) return Promise.reject(new Error('Unsupported browser model'));
    if (!modelPromises.has(name)) {
        reportBrowserModelStage('download');
        const modelBytes = fetch(`/models/${name}`).then(response => {
            if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
            return response.arrayBuffer();
        });
        const promise = Promise.all([
            import('@ultralytics/yolo'),
            import('@ultralytics/yolo/pkg/ultralytics_inference_web_bg.wasm?url'),
            modelBytes,
        ]).then(async ([{YOLO}, {default: wasmUrl}, bytes]) => {
            reportBrowserModelStage('load');
            const model = await YOLO.load(bytes, {
                wasmUrl,
                ortBaseUrl: new URL('/models/ort/', window.location.origin),
                device: 'cpu',
            });
            if (model.task !== expectedTask || (expectedTask !== 'depth' && Object.keys(model.names).length === 0)) {
                model.free();
                throw new Error(`${name} 模型缺少检测任务或类别信息 / detection metadata is missing`);
            }
            return model;
        }).catch(error => {
            modelPromises.delete(name);
            throw error;
        });
        modelPromises.set(name, promise);
    }
    return modelPromises.get(name) as Promise<YOLO>;
};

export const predictBrowserTask = async (blob: Blob, name: string): Promise<Results> => {
    const task = BROWSER_TASK_MODELS.find(model => model.name === name)?.task;
    if (!task) throw new Error('Unsupported browser task model');
    const model = await loadDetector(name);
    reportBrowserModelStage('infer');
    return model.predict(blob,
        task === 'depth' ? {colormap: BROWSER_DEPTH_VISUALIZATION.colormap,
            depthViz: BROWSER_DEPTH_VISUALIZATION.depthViz} : undefined);
};

export const browserDetectionClassNames = async (): Promise<string[]> => {
    const model = await loadDetector(selectedModel);
    return Object.values(model.names);
};

export const predictInBrowser = async (
    blob: Blob,
    {conf, iou, max_det, classes}: Pick<InferenceParams, 'conf' | 'iou' | 'max_det' | 'classes'>,
): Promise<DetectionResult[]> => {
    const modelName = selectedModel;
    const model = await loadDetector(modelName);
    const classIds = (classes || '').split(',')
        .map(value => value.trim())
        .filter(Boolean)
        .map(Number)
        .filter(id => Number.isSafeInteger(id) && id >= 0);
    reportBrowserModelStage('infer');
    const {boxes} = await model.predict(blob, {conf, iou, classes: classIds.length ? classIds : undefined});
    const limit = Number.isFinite(max_det) ? Math.max(0, max_det) : undefined;
    return boxes.slice(0, limit).map(box => ({
        bbox: [box.x1, box.y1, box.x2, box.y2],
        info: {
            id: box.cls,
            name: box.name,
            confidence: box.conf,
            modelSource: 'browser',
            modelName,
        },
    }));
};
