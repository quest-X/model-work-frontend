import type {InferenceSession} from 'onnxruntime-web';

let sessionPromise: Promise<InferenceSession> | undefined;

export function topDigit(logits: ArrayLike<number>): {digit: number; confidence: number} {
    if (logits.length !== 10) throw new Error('MNIST model returned an invalid result');
    let digit = 0;
    for (let i = 1; i < logits.length; i++) if (logits[i] > logits[digit]) digit = i;
    const peak = logits[digit];
    const total = Array.from(logits).reduce((sum, value) => sum + Math.exp(value - peak), 0);
    return {digit, confidence: 1 / total};
}

export async function classifyDigit(blob: Blob): Promise<{digit: number; confidence: number}> {
    const ort = await import('onnxruntime-web');
    ort.env.wasm.wasmPaths = new URL('/models/sam-ort/', self.location.origin).href;
    if (!sessionPromise) {
        sessionPromise = ort.InferenceSession.create('/models/mnist-8.onnx', {executionProviders: ['wasm']})
            .catch(error => {sessionPromise = undefined; throw error;});
    }
    const session = await sessionPromise;
    const image = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 28;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot read MNIST image');
    context.drawImage(image, 0, 0, 28, 28);
    image.close();
    const rgba = context.getImageData(0, 0, 28, 28).data;
    const pixels = new Float32Array(28 * 28);
    for (let i = 0; i < pixels.length; i++) {
        const offset = i * 4;
        pixels[i] = (rgba[offset] * .299 + rgba[offset + 1] * .587 + rgba[offset + 2] * .114) / 255;
    }
    const output = await session.run({[session.inputNames[0]]: new ort.Tensor('float32', pixels, [1, 1, 28, 28])});
    return topDigit(output[session.outputNames[0]].data as Float32Array);
}
