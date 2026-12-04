import {BROWSER_DETECTION_MODELS} from './BrowserObjectDetector';
import {BROWSER_SAM_MODEL} from './BrowserSam';

export const DEMO_MODEL_SELECTED = 'opensight:demo-model-selected';
export const BROWSER_OCR_MODEL = 'ppocrv5_mobile';

export const demoInferenceModels = [
    ...BROWSER_DETECTION_MODELS.map(name => ({
        name, displayName: `ultralytics/${name.replace(/\.onnx$/, '')}`, task: 'detect' as const,
    })),
    {name: BROWSER_SAM_MODEL, displayName: 'Meta/SAM ViT-B', task: 'segment' as const},
    {name: BROWSER_OCR_MODEL, displayName: 'PP-OCRv5 Mobile', task: 'ocr' as const},
];

export const demoInferenceLabels = (zh: boolean) => ({
    detection: zh ? 'Ultralytics 检测模型' : 'Ultralytics Detection Models',
    segmentation: zh ? 'Meta 分割模型' : 'Meta Segmentation Models',
    ocr: zh ? 'PaddleOCR 字符识别' : 'PaddleOCR Character Recognition',
});
