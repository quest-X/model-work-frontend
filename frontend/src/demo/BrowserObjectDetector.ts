import type {YOLO} from '@ultralytics/yolo';
import type {DetectionResult, InferenceParams} from '../ai/DetectionAPIDetector';

export const BROWSER_DETECTION_MODEL = 'yolo26n.onnx';
export const BROWSER_DETECTION_MODELS = ['yolo26n.onnx', 'yolo11n.onnx', 'yolov8n.onnx'] as const;
let selectedModel: string = BROWSER_DETECTION_MODEL;
export const getBrowserDetector = (): string => selectedModel;

const modelPromises = new Map<string, Promise<YOLO>>();

export const selectBrowserDetector = (name: string): void => {
    if (!BROWSER_DETECTION_MODELS.some(model => model === name)) throw new Error('Unsupported browser model');
    selectedModel = name;
};

const loadDetector = (name: string): Promise<YOLO> => {
    if (!modelPromises.has(name)) {
        const promise = Promise.all([
            import('@ultralytics/yolo'),
            import('@ultralytics/yolo/pkg/ultralytics_inference_web_bg.wasm?url'),
        ]).then(async ([{YOLO}, {default: wasmUrl}]) => {
            const model = await YOLO.load(`/models/${name}`, {
                wasmUrl,
                ortBaseUrl: new URL('/models/ort/', window.location.origin),
                device: 'cpu',
            });
            if (model.task !== 'detect' || Object.keys(model.names).length === 0) {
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
    return modelPromises.get(name)!;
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
