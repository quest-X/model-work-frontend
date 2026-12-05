import type {BrowserModelStage} from './BrowserModelStage';
import {loadBrowserOrt} from './BrowserYoloOrt';
import type {IRect} from '../interfaces/IRect';
import type {DigitClassification} from '../store/labels/types';

const inputSize = 28;
let runtime: ReturnType<typeof loadModel> | undefined;

declare const OffscreenCanvas: new (width: number, height: number) => {
    getContext(type: '2d', options: {alpha: boolean}): Pick<CanvasRenderingContext2D, 'drawImage' | 'getImageData'> | null;
};

export type BrowserDigitResult = {classification: DigitClassification; bounds: IRect | null};

async function loadModel(reportStage: (stage: BrowserModelStage) => void) {
    reportStage('download');
    const ort = await loadBrowserOrt();
    reportStage('load');
    const session = await ort.InferenceSession.create('/models/mnist-12.onnx', {executionProviders: ['wasm']});
    return {session, Tensor: ort.Tensor};
}

export function classifyDigitScores(scores: Float32Array): DigitClassification {
    if (scores.length !== 10 || !scores.every(Number.isFinite)) {
        throw new Error('MNIST-12 did not return ten finite digit scores');
    }
    const maximum = Math.max(...scores);
    const digit = scores.indexOf(maximum);
    const confidence = 1 / scores.reduce((total, score) => total + Math.exp(score - maximum), 0);
    return {digit, confidence};
}

export function findDigitBounds(grayscale: Float32Array, width: number, height: number): IRect | null {
    let left = inputSize, top = inputSize, right = 0, bottom = 0;
    // shortcut: MNIST160 has one light digit on black. Use a detector for cluttered or multi-digit images.
    for (let i = 0; i < grayscale.length; i++) {
        if (grayscale[i] < .2) continue;
        const x = i % inputSize;
        const y = Math.floor(i / inputSize);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
    }
    if (left === inputSize) return null;
    left = Math.max(0, left - 1);
    top = Math.max(0, top - 1);
    right = Math.min(inputSize, right + 1);
    bottom = Math.min(inputSize, bottom + 1);
    const sx = width / inputSize, sy = height / inputSize;
    return {x: left * sx, y: top * sy, width: (right - left) * sx, height: (bottom - top) * sy};
}

export async function classifyBrowserDigit(source: Blob, reportStage: (stage: BrowserModelStage) => void): Promise<BrowserDigitResult> {
    runtime ??= loadModel(reportStage).catch(error => {
        runtime = undefined;
        throw error;
    });
    const {session, Tensor} = await runtime;
    const image = await createImageBitmap(source);
    const {width, height} = image;
    const canvas = new OffscreenCanvas(inputSize, inputSize);
    const context = canvas.getContext('2d', {alpha: false});
    try {
        if (!context) throw new Error('Cannot prepare the digit image for inference');
        context.drawImage(image, 0, 0, inputSize, inputSize);
    } finally {
        image.close();
    }
    const rgba = context.getImageData(0, 0, inputSize, inputSize).data;
    const grayscale = new Float32Array(inputSize * inputSize);
    for (let i = 0; i < grayscale.length; i++) {
        const pixel = i * 4;
        grayscale[i] = (0.299 * rgba[pixel] + 0.587 * rgba[pixel + 1] + 0.114 * rgba[pixel + 2]) / 255;
    }
    reportStage('infer');
    const tensor = new Tensor('float32', grayscale, [1, 1, inputSize, inputSize]);
    const output = await session.run({[session.inputNames[0]]: tensor}).finally(() => tensor.dispose());
    try {
        const scores = output[session.outputNames[0]]?.data;
        if (!(scores instanceof Float32Array)) throw new Error('MNIST-12 returned an unexpected output type');
        return {classification: classifyDigitScores(scores), bounds: findDigitBounds(grayscale, width, height)};
    } finally {
        Object.values(output).forEach(result => result.dispose());
    }
}
