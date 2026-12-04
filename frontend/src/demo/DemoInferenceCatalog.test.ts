import samples from './UltralyticsSamples.json';
import {demoInferenceModels, recommendedDemoModel} from './DemoInferenceCatalog';

it('assigns a real task model to every bundled dataset', () => {
    for (const sample of samples.filter(item => item.id !== 'demo-ultralytics-mnist160')) {
        const recommended = recommendedDemoModel(sample.id);
        expect(recommended).toBeDefined();
        expect(demoInferenceModels.some(model => model.name === recommended)).toBe(true);
    }
    expect(recommendedDemoModel('demo-ultralytics-dota8')).toBe('yolo26n-obb.onnx');
    expect(recommendedDemoModel('demo-ultralytics-coco8-pose')).toBe('yolo26n-pose.onnx');
    expect(recommendedDemoModel('demo-ultralytics-coco8-seg')).toBe('yolo26n-seg.onnx');
    expect(recommendedDemoModel('demo-ultralytics-mnist160')).toBeUndefined();
    expect(recommendedDemoModel('demo-ocr')).toBe('ppocrv5_mobile');
    expect(recommendedDemoModel('demo-classify')).toBe('yolo26n-cls.onnx');
    expect(recommendedDemoModel('user-imported-data')).toBeUndefined();
});

it('exposes each supported browser task in the catalog', () => {
    expect(new Set(demoInferenceModels.map(model => model.task))).toEqual(
        new Set(['detect', 'segment', 'obb', 'pose', 'depth', 'classify', 'semantic', 'ocr']));
});
