import {BROWSER_DETECTION_MODELS} from './BrowserObjectDetector';
import {BROWSER_SAM_MODEL} from './BrowserSam';

export const DEMO_MODEL_SELECTED = 'opensight:demo-model-selected';

export const demoInferenceModels = [
    ...BROWSER_DETECTION_MODELS.map(name => ({
        name, displayName: `ultralytics/${name.replace(/\.onnx$/, '')}`, task: 'detect' as const,
    })),
    {name: BROWSER_SAM_MODEL, displayName: 'Meta/SAM ViT-B', task: 'segment' as const},
];

export const demoInferenceLabels = (zh: boolean) => ({
    detection: zh ? 'Ultralytics 检测模型' : 'Ultralytics Detection Models',
    segmentation: zh ? 'Meta 分割模型' : 'Meta Segmentation Models',
    ocr: zh ? 'PaddleOCR 字符识别' : 'PaddleOCR Character Recognition',
    ocrAvailability: zh ? '需连接自托管推理引擎' : 'Requires a self-hosted inference engine',
});
