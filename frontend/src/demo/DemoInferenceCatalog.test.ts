import {demoHistoryExamples} from './DemoExamples';
import {demoInferenceModels, formatDemoModelName, recommendedDemoModel} from './DemoInferenceCatalog';

it('assigns a model to each fixed example and covers every model in the demo catalog', () => {
    expect(new Set(demoHistoryExamples.map(sample => recommendedDemoModel(sample.id))))
        .toEqual(new Set(demoInferenceModels.map(model => model.name)));
    expect(recommendedDemoModel('demo-ultralytics-coco128')).toBe('yolo26n.onnx');
    expect(recommendedDemoModel('demo-ultralytics-coco8-pose')).toBe('yolo26n-pose.onnx');
    expect(recommendedDemoModel('demo-depth')).toBe('yolo26n-depth.onnx');
    expect(recommendedDemoModel('demo-sam-prompt')).toBe('sam_vit_b.onnx');
    expect(recommendedDemoModel('demo-ultralytics-dota8')).toBe('yolo26n-obb.onnx');
    expect(recommendedDemoModel('demo-ultralytics-mimi')).toBe('yolo26n.onnx');
    expect(recommendedDemoModel('demo-ultralytics-airplane_5237590')).toBe('yolo26n-depth.onnx');
    expect(recommendedDemoModel('demo-ultralytics-cat_7429360')).toBe('yolo26n.onnx');
    expect(recommendedDemoModel('demo-ultralytics-cat_dog_9400102')).toBe('yolo26n.onnx');
    expect(recommendedDemoModel('demo-ultralytics-dog_4166347')).toBe('yolo26n-seg.onnx');
    expect(recommendedDemoModel('demo-ultralytics-mnist160')).toBe('mnist-12.onnx');
    expect(recommendedDemoModel('demo-ocr')).toBe('ppocrv5_mobile');
    expect(recommendedDemoModel('demo-classify')).toBeUndefined();
    expect(recommendedDemoModel('user-imported-data')).toBeUndefined();
});

it('exposes each supported browser task in the catalog', () => {
    expect(new Set(demoInferenceModels.map(model => model.task))).toEqual(
        new Set(['detect', 'segment', 'obb', 'pose', 'depth', 'ocr', 'classify']));
    expect(demoInferenceModels.some(model => model.name === 'yolo26n-sem.onnx')).toBe(false);
    expect(recommendedDemoModel('demo-semantics')).toBeUndefined();
    expect(demoInferenceModels.some(model => model.name === 'yolo26n-cls.onnx')).toBe(false);
});

it('formats model names with their task type', () => {
    expect(formatDemoModelName(demoInferenceModels[0], true)).toBe('yolo26n(目标检测)');
    expect(formatDemoModelName(demoInferenceModels[0], false)).toBe('yolo26n(Object Detection)');
    const ocr = demoInferenceModels.find(model => model.name === 'ppocrv5_mobile');
    if (!ocr) throw new Error('OCR model missing');
    expect(formatDemoModelName(ocr, true))
        .toBe('PP-OCRv5 Mobile(字符识别)');
});
