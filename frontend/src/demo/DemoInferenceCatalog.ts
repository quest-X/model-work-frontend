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

const demoTaskNames = {
    detect: ['目标检测', 'Object Detection'],
    segment: ['实例分割', 'Instance Segmentation'],
    depth: ['深度估计', 'Depth Estimation'],
    classify: ['图像分类', 'Image Classification'],
    pose: ['姿态估计', 'Pose Estimation'],
    obb: ['旋转框检测', 'Oriented Box Detection'],
    ocr: ['文字识别', 'Text Recognition'],
} as const;

export const formatDemoModelName = (model: typeof demoInferenceModels[number], zh: boolean): string =>
    `${model.displayName.replace(/^(ultralytics|Meta)\//, '')}(${demoTaskNames[model.task][zh ? 0 : 1]})`;

const recommendedByDataset: Record<string, string> = {
    'demo-depth': 'yolo26n-depth.onnx',
    'demo-classify': 'yolo26n-cls.onnx',
    'demo-sam-prompt': BROWSER_SAM_MODEL,
    'demo-ocr': BROWSER_OCR_MODEL,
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
