import samples from './UltralyticsSamples.json';
import {demoInferenceModels, formatDemoModelName, recommendedDemoModel} from './DemoInferenceCatalog';

it('assigns a real task model to every bundled dataset', () => {
    for (const sample of samples.filter(item =>
        !['demo-ultralytics-mnist160', 'demo-semantics'].includes(item.id))) {
        const recommended = recommendedDemoModel(sample.id);
        expect(recommended).toBeDefined();
        expect(demoInferenceModels.some(model => model.name === recommended)).toBe(true);
    }
    expect(recommendedDemoModel('demo-ultralytics-dota8')).toBe('yolo26n-obb.onnx');
    expect(recommendedDemoModel('demo-ultralytics-coco8-pose')).toBe('yolo26n-pose.onnx');
    expect(recommendedDemoModel('demo-ultralytics-coco8-seg')).toBe('yolo26n-seg.onnx');
    expect(recommendedDemoModel('demo-ultralytics-mnist160')).toBeUndefined();
    expect(recommendedDemoModel('demo-ocr')).toBe('ppocrv5_mobile');
    expect(recommendedDemoModel('demo-classify')).toBeUndefined();
    expect(recommendedDemoModel('user-imported-data')).toBeUndefined();
});

it('exposes each supported browser task in the catalog', () => {
    expect(new Set(demoInferenceModels.map(model => model.task))).toEqual(
        new Set(['detect', 'segment', 'obb', 'pose', 'depth', 'ocr']));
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
        .toBe('PP-OCRv5 Mobile(文字识别)');
});
