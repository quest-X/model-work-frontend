import type {YOLO} from '@ultralytics/yolo';
import type {DetectionResult, InferenceParams} from '../ai/DetectionAPIDetector';

export const BROWSER_DETECTION_MODEL = 'yolo26n.onnx';

let modelPromise: Promise<YOLO> | undefined;

const loadDetector = (): Promise<YOLO> => {
    if (!modelPromise) {
        modelPromise = Promise.all([
            import('@ultralytics/yolo'),
            import('@ultralytics/yolo/pkg/ultralytics_inference_web_bg.wasm?url'),
        ]).then(async ([{YOLO}, {default: wasmUrl}]) => {
            const model = await YOLO.load(`/models/${BROWSER_DETECTION_MODEL}`, {
                wasmUrl,
                ortBaseUrl: new URL('/models/ort/', window.location.origin),
                device: 'cpu',
            });
            if (model.task !== 'detect' || Object.keys(model.names).length === 0) {
                model.free();
                throw new Error('YOLO26n 模型缺少检测任务或类别信息 / YOLO26n detection metadata is missing');
            }
            return model;
        }).catch(error => {
            modelPromise = undefined;
            throw error;
        });
    }
    return modelPromise;
};

export const browserDetectionClassNames = async (): Promise<string[]> => {
    const model = await loadDetector();
    return Object.values(model.names);
};

export const predictInBrowser = async (
    blob: Blob,
    {conf, iou, max_det, classes}: Pick<InferenceParams, 'conf' | 'iou' | 'max_det' | 'classes'>,
): Promise<DetectionResult[]> => {
    const model = await loadDetector();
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
            modelName: BROWSER_DETECTION_MODEL,
        },
    }));
};
