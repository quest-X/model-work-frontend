import {contours} from 'd3-contour';
import type {SamImageProcessor, SamImageProcessorResult, SamModel as SamModelInstance} from '@huggingface/transformers';
import type {SegmentationResult} from '../ai/SegmentationAPIDetector';

import type {BrowserModelStage} from './BrowserModelStage';

export const BROWSER_SAM_MODEL = 'sam_vit_b.onnx';
const MODEL_ID = 'onnx-community/sam-vit-base-ONNX';
const REVISION = '0a968b695af3aa98829b5daadc574daf7231c778';
export type BrowserSamPrompt = {points?: [number, number][]; pointLabels?: number[]; bbox?: [number, number, number, number]};

type SamRuntime = Awaited<ReturnType<typeof createRuntime>>;
type SamProvider = 'wasm' | 'webgpu';
type SamImageFeatures = {
    bytes: Uint8Array;
    contentType: string;
    embeddings: Awaited<ReturnType<SamModelInstance['get_image_embeddings']>>;
    originalSizes: SamImageProcessorResult['original_sizes'];
    reshapedSizes: SamImageProcessorResult['reshaped_input_sizes'];
};
let activeRuntime: SamRuntime | undefined;
let lastImageFeatures: SamImageFeatures | undefined;
let webGpuFailed = false;

async function createRuntime(provider: SamProvider, onStage?: (stage: BrowserModelStage) => void) {
    const {SamModel, AutoProcessor, RawImage, env} = await import('@huggingface/transformers');
    if (env.backends.onnx.wasm) {
        env.backends.onnx.wasm.wasmPaths = new URL('/models/sam-ort/', self.location.origin).href;
        // Reserve at least half of the available logical cores for playback and other work.
        env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
            ? Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2)))
            : 1;
    }
    onStage?.('download');
    // The upstream signed q8 encoder uses a ConvInteger kernel unavailable in our WASM build.
    const device = provider === 'webgpu'
        ? {vision_encoder: 'webgpu', prompt_encoder_mask_decoder: 'wasm'} as const
        : 'wasm' as const;
    const downloadedWeights = new Set<string>();
    const options = {revision: REVISION, dtype: 'uint8' as const, device,
        progress_callback: ({status, file}: {status: string; file?: string}) => {
            if (status === 'progress') onStage?.('download');
            if (status === 'done' && file?.endsWith('.onnx')) {
                downloadedWeights.add(file);
                if (downloadedWeights.size === 2) onStage?.('load');
            }
        },
    };
    const load = async () => {
        const [model, processor] = await Promise.allSettled([
            SamModel.from_pretrained(MODEL_ID, options), AutoProcessor.from_pretrained(MODEL_ID, options),
        ]);
        if (model.status === 'rejected') throw model.reason;
        if (processor.status === 'rejected') {
            await model.value.dispose().catch(() => undefined);
            throw processor.reason;
        }
        return {provider, model: model.value as SamModelInstance,
            imageProcessor: processor.value.image_processor as SamImageProcessor, RawImage};
    };
    // This worker loads each revision from one origin at a time.
    const {remoteHost, remotePathTemplate} = env;
    try {
        env.remoteHost = new URL('/models/sam/', self.location.origin).href;
        env.remotePathTemplate = '{revision}/';
        return await load();
    } catch {
        downloadedWeights.clear();
        onStage?.('download');
    } finally {
        env.remoteHost = remoteHost;
        env.remotePathTemplate = remotePathTemplate;
    }
    return load();
}

function releaseImageFeatures(): void {
    if (!lastImageFeatures) return;
    for (const tensor of Object.values(lastImageFeatures.embeddings)) tensor.dispose();
    lastImageFeatures = undefined;
}

async function loadRuntime(provider: SamProvider, onStage?: (stage: BrowserModelStage) => void): Promise<SamRuntime> {
    if (activeRuntime?.provider === provider) return activeRuntime;
    if (activeRuntime) {
        const previous = activeRuntime;
        activeRuntime = undefined;
        releaseImageFeatures();
        await previous.model.dispose().catch(() => undefined);
    }
    activeRuntime = await createRuntime(provider, onStage);
    return activeRuntime;
}

async function runWithSamRuntime<T>(preferWebGpu: boolean, onStage: ((stage: BrowserModelStage) => void) | undefined,
    run: (runtime: SamRuntime) => Promise<T>): Promise<T> {
    if (preferWebGpu && !webGpuFailed && typeof navigator !== 'undefined' && 'gpu' in navigator) {
        try {
            return await run(await loadRuntime('webgpu', onStage));
        } catch {
            // Keep this worker on WASM after a GPU failure, including when preparation retries.
            webGpuFailed = true;
        }
    }
    return run(await loadRuntime('wasm', onStage));
}

async function getImageFeatures(blob: Blob, {model, imageProcessor, RawImage}: SamRuntime,
    onStage?: (stage: BrowserModelStage) => void): Promise<SamImageFeatures> {
    // The worker receives a fresh Blob on each request, even for the same image.
    const previous = lastImageFeatures;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (previous?.contentType === blob.type && previous.bytes.length === bytes.length &&
        bytes.every((byte, index) => byte === previous.bytes[index])) {
        return previous;
    }

    onStage?.('encode');
    const image = await RawImage.read(blob);
    const {pixel_values, original_sizes, reshaped_input_sizes} = await imageProcessor(image) as SamImageProcessorResult;
    try {
        const embeddings = await model.get_image_embeddings({pixel_values});
        releaseImageFeatures();
        lastImageFeatures = {bytes, contentType: blob.type, embeddings,
            originalSizes: original_sizes, reshapedSizes: reshaped_input_sizes};
        return lastImageFeatures;
    } finally {
        pixel_values.dispose();
    }
}

export function maskToPolygon(mask: Uint8Array, width: number, height: number): [number, number][] {
    const rings = contours().size([width, height]).thresholds([0.5])(Array.from(mask))[0]?.coordinates || [];
    const area = (ring: number[][]): number => Math.abs(ring.reduce((sum, point, index) => {
        const next = ring[(index + 1) % ring.length];
        return sum + point[0] * next[1] - next[0] * point[1];
    }, 0));
    const outer = rings.map(polygon => polygon[0]).filter(Boolean).sort((a, b) => area(b) - area(a))[0];
    if (!outer || outer.length < 4) return [];
    const stride = Math.max(1, Math.ceil((outer.length - 1) / 1000));
    return outer.slice(0, -1).filter((_, index) => index % stride === 0)
        .map(([x, y]) => [Math.max(0, Math.min(width, x)), Math.max(0, Math.min(height, y))]);
}

export async function prepareBrowserSam(
    blob: Blob, onStage?: (stage: BrowserModelStage) => void, preferWebGpu = false,
): Promise<void> {
    await runWithSamRuntime(preferWebGpu, onStage, runtime => getImageFeatures(blob, runtime, onStage));
}

async function decodePrompt({model, imageProcessor}: SamRuntime,
    {embeddings, originalSizes, reshapedSizes}: SamImageFeatures, points: [number, number][], pointLabels: number[],
): Promise<SegmentationResult[]> {
    const inputPoints = imageProcessor.reshape_input_points([points], originalSizes, reshapedSizes);
    const inputLabels = imageProcessor.add_input_labels([pointLabels], inputPoints);
    const output = await model({...embeddings, input_points: inputPoints, input_labels: inputLabels});
    const masks = await imageProcessor.post_process_masks(output.pred_masks, originalSizes, reshapedSizes);
    const scores = Array.from(output.iou_scores.data as Float32Array);
    const best = scores.reduce((index, score, i) => score > scores[index] ? i : index, 0);
    const [height, width] = originalSizes[0];
    const size = width * height;
    const mask = (masks[0].data as Uint8Array).subarray(best * size, (best + 1) * size);
    const polygon = maskToPolygon(mask, width, height);
    if (polygon.length < 3) return [];
    const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
    return [{info: {id: 0, name: 'object', confidence: scores[best]},
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], mask: polygon}];
}

export async function predictWithBrowserSam(
    blob: Blob, prompt: BrowserSamPrompt, onStage?: (stage: BrowserModelStage) => void, preferWebGpu = false,
): Promise<SegmentationResult[]> {
    const {points, pointLabels} = prompt;
    if (!points?.length || prompt.bbox) throw new Error('此 SAM 模型支持点提示，请在目标上点击放置提示点。');
    return runWithSamRuntime(preferWebGpu, onStage, async runtime => {
        const features = await getImageFeatures(blob, runtime, onStage);
        onStage?.('infer');
        return decodePrompt(runtime, features, points, pointLabels || points.map(() => 1));
    });
}
