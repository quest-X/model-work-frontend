import {BROWSER_DETECTION_MODEL, getBrowserDetector, predictBrowserTask, selectBrowserDetector} from './BrowserObjectDetector';

it('limits browser detection to YOLO26n and rejects stale or unknown model paths', () => {
    selectBrowserDetector(BROWSER_DETECTION_MODEL);
    expect(() => selectBrowserDetector('yolo11n.onnx')).toThrow();
    expect(() => selectBrowserDetector('yolov8n.onnx')).toThrow();
    expect(() => selectBrowserDetector('../model.onnx')).toThrow();
    expect(getBrowserDetector()).toBe(BROWSER_DETECTION_MODEL);
});

it('rejects the withdrawn classification model before loading it', async () => {
    await expect(predictBrowserTask(new Blob(['image']), 'yolo26n-cls.onnx'))
        .rejects.toThrow('Unsupported browser task model');
});
