import {BROWSER_DETECTION_MODEL, getBrowserDetector, selectBrowserDetector} from './BrowserObjectDetector';

afterEach(() => selectBrowserDetector(BROWSER_DETECTION_MODEL));

it('selects available detectors and rejects unknown model paths', () => {
    selectBrowserDetector('yolo11n.onnx');
    expect(getBrowserDetector()).toBe('yolo11n.onnx');
    selectBrowserDetector('yolov8n.onnx');
    expect(getBrowserDetector()).toBe('yolov8n.onnx');
    expect(() => selectBrowserDetector('../model.onnx')).toThrow();
    expect(getBrowserDetector()).toBe('yolov8n.onnx');
});
