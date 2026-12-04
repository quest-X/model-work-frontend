import {reportBrowserModelStage} from './BrowserModelStage';
import type {PaddleOCR} from '@paddleocr/paddleocr-js';

type BrowserOcr = Awaited<ReturnType<typeof PaddleOCR.create>>;

export interface OCRRegion {
    text: string;
    bbox: [number, number, number, number];
    confidence: number;
}

let model: Promise<BrowserOcr> | undefined;

async function loadOcr(): Promise<BrowserOcr> {
    const {PaddleOCR} = await import('@paddleocr/paddleocr-js');
    const asset = (modelName: string) => ({
        url: new URL(`/models/ocr/${modelName}_onnx_infer.tar`, window.location.href).href,
    });
    return PaddleOCR.create({
        worker: true,
        textDetectionModelName: 'PP-OCRv5_mobile_det',
        textDetectionModelAsset: asset('PP-OCRv5_mobile_det'),
        textRecognitionModelName: 'PP-OCRv5_mobile_rec',
        textRecognitionModelAsset: asset('PP-OCRv5_mobile_rec'),
        ortOptions: {
            backend: 'wasm',
            wasmPaths: new URL('/models/ocr-ort/', window.location.href).href,
            numThreads: 1,
        },
    });
}

export async function recognizeBrowserText(image: Blob, signal: AbortSignal): Promise<OCRRegion[]> {
    if (!model) {
        reportBrowserModelStage('prepare');
        model = loadOcr().catch(error => {
            model = undefined;
            throw error;
        });
    }
    const ocr = await model;
    if (signal.aborted) throw new DOMException('OCR cancelled', 'AbortError');
    reportBrowserModelStage('infer');
    const [result] = await ocr.predict(image);
    return result.items.map(({text, score, poly}) => {
        const x = poly.map(point => point[0]);
        const y = poly.map(point => point[1]);
        return {text, confidence: score, bbox: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]};
    });
}
