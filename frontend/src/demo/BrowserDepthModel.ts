import type {Results} from '@ultralytics/yolo';
import type * as OnnxRuntime from 'onnxruntime-web';
import type {BrowserModelStage} from './BrowserModelStage';
import {loadBrowserOrt} from './BrowserYoloOrt';

declare const OffscreenCanvas: new (width: number, height: number) => {
    getContext(type: '2d'): Pick<CanvasRenderingContext2D, 'drawImage' | 'getImageData'> | null;
    convertToBlob(options: {type: string; quality: number}): Promise<Blob>;
};
declare const GPUBufferUsage: {readonly COPY_DST: number; readonly STORAGE: number};

type DepthExecutionProvider = 'wasm' | 'webgpu';
type DepthGpuBuffer = OnnxRuntime.Tensor.GpuBufferType & {destroy(): void};
type DepthGpuDevice = {
    createBuffer(options: {size: number; usage: number}): DepthGpuBuffer;
    queue: {writeBuffer(buffer: DepthGpuBuffer, offset: number, input: Float32Array): void};
};
type DepthSession = {
    runtime: typeof OnnxRuntime;
    session: OnnxRuntime.InferenceSession;
    provider: DepthExecutionProvider;
    graphInput?: {device: DepthGpuDevice; buffer: DepthGpuBuffer; tensor: OnnxRuntime.Tensor};
};
export type BrowserTaskResult = Results & {
    depthSamples?: Uint16Array; depthPreview?: Blob; depthExecutionProvider?: DepthExecutionProvider;
};
export type DepthPrediction = {
    values: Float32Array;
    outputWidth: number;
    outputHeight: number;
    width: number;
    height: number;
    depthExecutionProvider: DepthExecutionProvider;
    speed: Pick<Results['speed'], 'preprocess' | 'inference'>;
};
// The staged YOLO26n depth ONNX has a fixed [1, 3, 768, 768] RGB input.
const inputSize = 768;
let depthSession: Promise<DepthSession> | undefined;

async function startDepthSession(name: string, provider: DepthExecutionProvider, tryGraph = false): Promise<DepthSession> {
    const runtime = await loadBrowserOrt(provider);
    const executionProviders = provider === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'];
    const useGraph = tryGraph && typeof GPUBufferUsage !== 'undefined' && typeof runtime.Tensor.fromGpuBuffer === 'function';
    const graphProvider = {name: 'webgpu', enableGraphCapture: true} as const;
    const session = await runtime.InferenceSession.create(`/models/${name}`, useGraph ? {
        executionProviders: [graphProvider, 'wasm'], enableGraphCapture: true, preferredOutputLocation: 'gpu-buffer',
    } : {executionProviders});
    const active: DepthSession = {runtime, session, provider};
    if (!useGraph) return active;

    let buffer: DepthGpuBuffer | undefined;
    try {
        // Captured commands refer to the same input buffer on every frame.
        const device = await runtime.env.webgpu.device as DepthGpuDevice;
        buffer = device.createBuffer({size: 3 * inputSize * inputSize * Float32Array.BYTES_PER_ELEMENT,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST});
        const tensor = runtime.Tensor.fromGpuBuffer(buffer, {dataType: 'float32', dims: [1, 3, inputSize, inputSize]});
        active.graphInput = {device, buffer, tensor};
        return active;
    } catch (error) {
        await session.release().catch(() => undefined);
        buffer?.destroy();
        throw error;
    }
}

function loadDepthSession(name: string): Promise<DepthSession> {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
        return startDepthSession(name, 'webgpu', true)
            .catch(() => startDepthSession(name, 'webgpu'))
            .catch(() => startDepthSession(name, 'wasm'));
    }
    return startDepthSession(name, 'wasm');
}

async function runDepthModel({runtime, session, graphInput}: DepthSession, input: Float32Array) {
    if (graphInput) {
        graphInput.device.queue.writeBuffer(graphInput.buffer, 0, input);
        const outputs = await session.run({[session.inputNames[0]]: graphInput.tensor});
        try {
            await outputs[session.outputNames[0]].getData();
            return outputs;
        } catch (error) {
            Object.values(outputs).forEach(tensor => tensor.dispose());
            throw error;
        }
    }
    const tensor = new runtime.Tensor('float32', input, [1, 3, inputSize, inputSize]);
    try {
        return await session.run({[session.inputNames[0]]: tensor});
    } finally {
        tensor.dispose();
    }
}

const isDepth = (value: number) => Number.isFinite(value) && value > 0;
const positiveInfinityBits = 0x7f800000;

function resizeDepth(raw: Float32Array, fromWidth: number, fromHeight: number, width: number, height: number) {
    const depth = new Float32Array(width * height);
    const scaleX = (fromWidth - 1) / Math.max(1, width - 1);
    const scaleY = (fromHeight - 1) / Math.max(1, height - 1);
    for (let y = 0; y < height; y++) {
        const sourceY = y * scaleY;
        const y0 = Math.floor(sourceY);
        const row = y0 * fromWidth;
        const nextRow = Math.min(y0 + 1, fromHeight - 1) * fromWidth;
        const dy = sourceY - y0;
        for (let x = 0; x < width; x++) {
            const sourceX = x * scaleX;
            const x0 = Math.floor(sourceX);
            const x1 = Math.min(x0 + 1, fromWidth - 1);
            const dx = sourceX - x0;
            const top = raw[row + x0] * (1 - dx) + raw[row + x1] * dx;
            const bottom = raw[nextRow + x0] * (1 - dx) + raw[nextRow + x1] * dx;
            depth[y * width + x] = top * (1 - dy) + bottom * dy;
        }
    }
    return depth;
}

function selectDepthAtRank(values: Float32Array, rank: number, start = 0): number {
    let left = start, right = values.length - 1;
    let remainingPasses = 2 * Math.ceil(Math.log2(values.length));
    while (left < right) {
        // Cap the cost of poorly balanced partitions on unusual depth maps.
        if (remainingPasses-- === 0) {
            values.subarray(left, right + 1).sort();
            break;
        }

        const pivot = values[Math.floor((left + right) / 2)];
        let lower = left, upper = right;
        while (lower <= upper) {
            while (values[lower] < pivot) lower++;
            while (values[upper] > pivot) upper--;
            if (lower <= upper) {
                const value = values[lower];
                values[lower++] = values[upper];
                values[upper--] = value;
            }
        }
        if (rank <= upper) right = upper;
        else if (rank >= lower) left = lower;
        else break;
    }
    return values[rank];
}

function depthRankBucket(counts: Uint32Array, rank: number, firstBucket: number) {
    let bucket = firstBucket;
    while (rank >= counts[bucket]) rank -= counts[bucket++];
    return {bucket, rank};
}

function depthStatistics(meters: Float32Array) {
    // Positive finite Float32 values have the same order as their unsigned bit patterns.
    const words = new Uint32Array(meters.buffer, meters.byteOffset, meters.length);
    const counts = new Uint32Array(0x8000);
    let count = 0, minimum = Infinity, maximum = 0, firstBucket = 0x8000;
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        if (word === 0 || word >= positiveInfinityBits) continue;
        const bucket = word >>> 16;
        counts[bucket]++;
        count++;
        if (bucket < firstBucket) firstBucket = bucket;
        const value = meters[i];
        if (value < minimum) minimum = value;
        if (value > maximum) maximum = value;
    }
    if (!count) return null;
    const near = depthRankBucket(counts, Math.floor((count - 1) * .02), firstBucket);
    const far = depthRankBucket(counts, Math.floor((count - 1) * .98), firstBucket);
    const nearValues = new Float32Array(counts[near.bucket]);
    const farValues = near.bucket === far.bucket ? nearValues : new Float32Array(counts[far.bucket]);
    let nearIndex = 0, farIndex = 0;
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        if (word === 0 || word >= positiveInfinityBits) continue;
        const bucket = word >>> 16;
        if (bucket === near.bucket) nearValues[nearIndex++] = meters[i];
        else if (bucket === far.bucket) farValues[farIndex++] = meters[i];
    }
    const high = 1 / selectDepthAtRank(nearValues, near.rank);
    const low = 1 / selectDepthAtRank(farValues, far.rank, nearValues === farValues ? near.rank : 0);
    return {min: minimum, max: maximum, low, high};
}

export function visualizeDepth(meters: Float32Array) {
    const depth = new Uint8Array(meters.length * 4);
    const depthSamples = new Uint16Array(meters.length);
    const stats = depthStatistics(meters);
    if (!stats) return {depth, depthSamples};
    const {min, max, low, high} = stats;
    const jet = (t: number, center: number) => Math.round(255 * Math.max(0, Math.min(1, 1.5 - Math.abs(4 * t - center))));
    for (let index = 0, pixel = 0; index < meters.length; index++, pixel += 4) {
        const value = meters[index];
        if (!isDepth(value)) continue;
        const t = high > low ? Math.max(0, Math.min(1, (1 / value - low) / (high - low))) : 0;
        depthSamples[index] = max > min ? 1 + Math.round((value - min) / (max - min) * 65534) : 1;
        depth[pixel] = jet(t, 3);
        depth[pixel + 1] = jet(t, 2);
        depth[pixel + 2] = jet(t, 1);
        depth[pixel + 3] = 255;
    }
    return {depth, depth_range: [min, max] as [number, number], depthSamples};
}

export async function inferMetricDepth(blob: Blob, name: string,
    reportStage: (stage: BrowserModelStage) => void): Promise<DepthPrediction> {
    if (!depthSession) {
        reportStage('download');
        reportStage('load');
        depthSession = loadDepthSession(name).catch(error => {
            depthSession = undefined;
            throw error;
        });
    }
    let active = await depthSession;
    const start = performance.now();
    const image = await createImageBitmap(blob);
    const {width, height} = image;
    const canvas = new OffscreenCanvas(inputSize, inputSize);
    let rgba: Uint8ClampedArray;
    try {
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not prepare the image for depth inference');
        context.drawImage(image, 0, 0, inputSize, inputSize);
        rgba = context.getImageData(0, 0, inputSize, inputSize).data;
    } finally {
        image.close();
    }
    const plane = inputSize * inputSize;
    const input = new Float32Array(plane * 3);
    for (let i = 0; i < plane; i++) {
        input[i] = rgba[i * 4] / 255;
        input[i + plane] = rgba[i * 4 + 1] / 255;
        input[i + plane * 2] = rgba[i * 4 + 2] / 255;
    }
    const inferStart = performance.now();
    reportStage('infer');
    let outputs: OnnxRuntime.InferenceSession.ReturnType;
    for (;;) {
        try {
            outputs = await runDepthModel(active, input);
            break;
        } catch (error) {
            if (active.provider !== 'webgpu') throw error;
            await active.session.release().catch(() => undefined);
            active.graphInput?.tensor.dispose();
            active.graphInput?.buffer.destroy();
            depthSession = (active.graphInput
                ? startDepthSession(name, 'webgpu').catch(() => startDepthSession(name, 'wasm'))
                : startDepthSession(name, 'wasm')).catch(fallbackError => {
                depthSession = undefined;
                throw fallbackError;
            });
            active = await depthSession;
        }
    }
    const inferEnd = performance.now();
    const output = outputs[active.session.outputNames[0]];
    try {
        const [outputHeight, outputWidth] = output.dims.slice(-2);
        if (!(output.data instanceof Float32Array) || !outputWidth || !outputHeight ||
            output.data.length !== outputWidth * outputHeight) {
            throw new Error('Unexpected YOLO26n depth output');
        }
        return {
            values: output.data.slice(), outputWidth, outputHeight, width, height,
            depthExecutionProvider: active.provider,
            speed: {preprocess: inferStart - start, inference: inferEnd - inferStart},
        };
    } finally {
        Object.values(outputs).forEach(tensor => tensor.dispose());
    }
}

export async function renderMetricDepth(blob: Blob, depthAlpha: number,
    {values, outputWidth, outputHeight, width, height, depthExecutionProvider, speed}: DepthPrediction): Promise<BrowserTaskResult> {
    const postStart = performance.now();
    const map = visualizeDepth(resizeDepth(values, outputWidth, outputHeight, width, height));
    const result: BrowserTaskResult = {task: 'depth', width, height, boxes: [], obb: [], keypoints: [],
        masks: new Uint8Array(), speed: {...speed, postprocess: 0}, ...map};
    const preview = new OffscreenCanvas(width, height);
    const {annotate} = await import('@ultralytics/yolo');
    await annotate(preview, blob, result, {depthAlpha});
    const depthPreview = await preview.convertToBlob({type: 'image/jpeg', quality: .85});
    return {...result, depth: undefined, depthPreview, depthExecutionProvider,
        speed: {...speed, postprocess: performance.now() - postStart}};
}

export async function predictMetricDepth(blob: Blob, name: string, depthAlpha: number,
    reportStage: (stage: BrowserModelStage) => void): Promise<BrowserTaskResult> {
    return renderMetricDepth(blob, depthAlpha, await inferMetricDepth(blob, name, reportStage));
}
