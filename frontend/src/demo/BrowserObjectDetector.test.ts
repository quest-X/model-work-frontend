import {BROWSER_DETECTION_MODEL, getBrowserDetector, selectBrowserDetector} from './BrowserObjectDetector';

it('limits browser detection to YOLO26n and rejects stale or unknown model paths', () => {
    selectBrowserDetector(BROWSER_DETECTION_MODEL);
    expect(() => selectBrowserDetector('yolo11n.onnx')).toThrow();
    expect(() => selectBrowserDetector('yolov8n.onnx')).toThrow();
    expect(() => selectBrowserDetector('../model.onnx')).toThrow();
    expect(getBrowserDetector()).toBe(BROWSER_DETECTION_MODEL);
});
