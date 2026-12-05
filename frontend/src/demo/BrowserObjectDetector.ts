import type {DetectionResult, InferenceParams} from '../ai/DetectionAPIDetector';

import {yieldToBrowser} from './BrowserModelStage';
import type {BrowserTaskResult} from './BrowserDepthModel';

export const BROWSER_DETECTION_MODEL = 'yolo26n.onnx';
export const BROWSER_DETECTION_MODELS = ['yolo26n.onnx'] as const;
export const BROWSER_TASK_MODELS = [
    {name: 'yolo26n-seg.onnx', task: 'segment' as const},
    {name: 'yolo26n-pose.onnx', task: 'pose' as const},
    {name: 'yolo26n-depth.onnx', task: 'depth' as const},
    {name: 'yolo26n-obb.onnx', task: 'obb' as const},
];
export const BROWSER_DEPTH_VISUALIZATION = {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65} as const;
let selectedModel: string = BROWSER_DETECTION_MODEL;
export const getBrowserDetector = (): string => selectedModel;

export const selectBrowserDetector = (name: string): void => {
    if (!BROWSER_DETECTION_MODELS.some(model => model === name)) throw new Error('Unsupported browser model');
    selectedModel = name;
};

export const predictBrowserTask = async (blob: Blob, name: string, onDepthInferred?: () => void): Promise<BrowserTaskResult> => {
    const task = BROWSER_TASK_MODELS.find(model => model.name === name)?.task;
    if (!task) throw new Error('Unsupported browser task model');
    const {runBrowserYolo} = await import('./BrowserYoloClient');
    if (task === 'depth') {
        const depthAlpha = BROWSER_DEPTH_VISUALIZATION.depthAlpha;
        if (!onDepthInferred) return runBrowserYolo({kind: 'depth', blob, name, depthAlpha});
        const prediction = await runBrowserYolo({kind: 'depth-inference', blob, name});
        const rendered = Promise.resolve().then(() => runBrowserYolo({kind: 'render-depth', blob, prediction, depthAlpha}))
            .catch(() => runBrowserYolo({kind: 'depth', blob, name, depthAlpha}));
        onDepthInferred();
        return rendered;
    }
    return runBrowserYolo({kind: 'predict', blob, name, task});
};

export const browserDetectionClassNames = async (): Promise<string[]> => {
    const name = selectedModel;
    const {runBrowserYolo} = await import('./BrowserYoloClient');
    return runBrowserYolo({kind: 'names', name, task: 'detect'});
};

export const predictInBrowser = async (
    blob: Blob,
    {conf, iou, max_det, classes}: Pick<InferenceParams, 'conf' | 'iou' | 'max_det' | 'classes'>,
): Promise<DetectionResult[]> => {
    const modelName = selectedModel;
    const {runBrowserYolo} = await import('./BrowserYoloClient');
    const classIds = (classes || '').split(',')
        .map(value => value.trim())
        .filter(Boolean)
        .map(Number)
        .filter(id => Number.isSafeInteger(id) && id >= 0);
    await yieldToBrowser();
    const {boxes} = await runBrowserYolo({kind: 'predict', blob, name: modelName, task: 'detect',
        options: {conf, iou, classes: classIds.length ? classIds : undefined}});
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
