import {BROWSER_DETECTION_MODEL, BROWSER_DETECTION_MODELS, BROWSER_TASK_MODELS} from './BrowserObjectDetector';
import {BROWSER_SAM_MODEL} from './BrowserSam';
import type {LabelName} from '../store/labels/types';
import {LabelUtil} from '../utils/LabelUtil';

export const DEMO_MODEL_SELECTED = 'opensight:demo-model-selected';
export const PET_PHOTO_EXAMPLE_ID = 'demo-sam-prompt';
export const BROWSER_OCR_MODEL = 'ppocrv5_mobile';
export const BROWSER_DIGIT_MODEL = 'mnist-12.onnx';
export const MNIST160_EXAMPLE_ID = 'demo-ultralytics-mnist160';
export const mnistLabelNames = (existing: LabelName[] = []): LabelName[] =>
    Array.from({length: 10}, (_, digit) => {
        const name = String(digit);
        return existing.find(label => label.name === name) ?? LabelUtil.createLabelName(name);
    });

const browserModelSizeBytes: Record<string, number> = {
    'yolo26n.onnx': 9941957,
    'yolo26n-seg.onnx': 11218582,
    'yolo26n-depth.onnx': 20772760,
    'yolo26n-pose.onnx': 12125856,
    'yolo26n-obb.onnx': 10207250,
};

export const demoInferenceModels = [
    ...BROWSER_DETECTION_MODELS.map(name => ({
        name, displayName: `ultralytics/${name.replace(/\.onnx$/, '')}`, task: 'detect' as const,
        sizeBytes: browserModelSizeBytes[name],
    })),
    ...BROWSER_TASK_MODELS.map(model => ({
        ...model, displayName: `ultralytics/${model.name.replace(/\.onnx$/, '')}`,
        sizeBytes: browserModelSizeBytes[model.name],
    })),
    // SAM is the pinned uint8 encoder + decoder; OCR is the detection + recognition tar archives.
    {name: BROWSER_SAM_MODEL, displayName: 'Meta/SAM ViT-B', task: 'segment' as const,
        sizeBytes: 100707058 + 4823491},
    {name: BROWSER_OCR_MODEL, displayName: 'PP-OCRv5 Mobile', task: 'ocr' as const,
        sizeBytes: 4843520 + 16701440},
    {name: BROWSER_DIGIT_MODEL, displayName: 'MNIST-12', task: 'classify' as const, sizeBytes: 26143},
];

export const formatDemoModelSize = (name: string): string | undefined => {
    const bytes = demoInferenceModels.find(model => model.name === name)?.sizeBytes;
    return bytes === undefined ? undefined : `${(bytes / 1000000).toFixed(1)} MB`;
};

const demoTaskNames = {
    detect: ['目标检测', 'Object Detection'],
    segment: ['实例分割', 'Instance Segmentation'],
    depth: ['深度估计', 'Depth Estimation'],
    pose: ['姿态估计', 'Pose Estimation'],
    obb: ['旋转框检测', 'Oriented Box Detection'],
    ocr: ['字符识别', 'Text Recognition'],
    classify: ['手写数字分类', 'Handwritten Digit Classification'],
} as const;

export const formatDemoModelName = (model: typeof demoInferenceModels[number], zh: boolean): string =>
    `${model.displayName.replace(/^(ultralytics|Meta)\//, '')}(${demoTaskNames[model.task][zh ? 0 : 1]})`;

const recommendedByDataset: Record<string, string> = {
    'demo-ultralytics-coco128': BROWSER_DETECTION_MODEL,
    'demo-ultralytics-coco8-pose': 'yolo26n-pose.onnx',
    'demo-ultralytics-dota8': 'yolo26n-obb.onnx',
    [MNIST160_EXAMPLE_ID]: BROWSER_DIGIT_MODEL,
    'demo-depth': 'yolo26n-depth.onnx',
    [PET_PHOTO_EXAMPLE_ID]: BROWSER_SAM_MODEL,
    'demo-ocr': BROWSER_OCR_MODEL,
    'demo-ultralytics-mimi': 'yolo26n.onnx',
    'demo-ultralytics-airplane_5237590': 'yolo26n-depth.onnx',
    'demo-ultralytics-cat_7429360': 'yolo26n.onnx',
    'demo-ultralytics-cat_dog_9400102': 'yolo26n.onnx',
    'demo-ultralytics-dog_4166347': 'yolo26n-seg.onnx',
};

export const recommendedDemoModel = (datasetId: string): string | undefined => recommendedByDataset[datasetId];
