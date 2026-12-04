import {BROWSER_DETECTION_MODELS, BROWSER_TASK_MODELS} from './BrowserObjectDetector';
import {BROWSER_SAM_MODEL} from './BrowserSam';

export const DEMO_MODEL_SELECTED = 'opensight:demo-model-selected';
export const BROWSER_OCR_MODEL = 'ppocrv5_mobile';

export const demoInferenceModels = [
    ...BROWSER_DETECTION_MODELS.map(name => ({
        name, displayName: `ultralytics/${name.replace(/\.onnx$/, '')}`, task: 'detect' as const,
    })),
    ...BROWSER_TASK_MODELS.map(model => ({
        ...model, displayName: `ultralytics/${model.name.replace(/\.onnx$/, '')}`,
    })),
    {name: BROWSER_SAM_MODEL, displayName: 'Meta/SAM ViT-B', task: 'segment' as const},
    {name: BROWSER_OCR_MODEL, displayName: 'PP-OCRv5 Mobile', task: 'ocr' as const},
];

const recommendedByDataset: Record<string, string> = {
    'demo-ultralytics-mimi': 'yolo26n.onnx',
    'demo-ultralytics-coco8': 'yolo26n.onnx',
    'demo-ultralytics-coco8-pose': 'yolo26n-pose.onnx',
    'demo-ultralytics-coco8-seg': 'yolo26n-seg.onnx',
    'demo-ultralytics-coco128': 'yolo26n.onnx',
    'demo-ultralytics-dota8': 'yolo26n-obb.onnx',
    'demo-ultralytics-airplane_5237590': 'yolo26n.onnx',
    'demo-ultralytics-cat_7429360': 'yolo26n.onnx',
    'demo-ultralytics-cat_dog_9400102': 'yolo26n.onnx',
    'demo-ultralytics-dog_4166347': 'yolo26n.onnx',
};

export const recommendedDemoModel = (datasetId: string): string | undefined => recommendedByDataset[datasetId];
