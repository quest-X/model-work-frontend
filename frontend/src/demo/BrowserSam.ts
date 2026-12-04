import {contours} from 'd3-contour';
import type {SegmentationResult} from '../ai/SegmentationAPIDetector';

import type {BrowserModelStage} from './BrowserModelStage';

export const BROWSER_SAM_MODEL = 'sam_vit_b.onnx';
const MODEL_ID = 'onnx-community/sam-vit-base-ONNX';
const REVISION = '0a968b695af3aa98829b5daadc574daf7231c778';
type Prompt = {points?: [number, number][]; pointLabels?: number[]; bbox?: [number, number, number, number]};

type SamRuntime = Awaited<ReturnType<typeof createRuntime>>;
let runtimePromise: Promise<SamRuntime> | undefined;

async function createRuntime(onStage?: (stage: BrowserModelStage) => void) {
    const {SamModel, AutoProcessor, RawImage, env} = await import('@huggingface/transformers');
    if (env.backends.onnx.wasm) {
        env.backends.onnx.wasm.wasmPaths = new URL('/models/sam-ort/', self.location.origin).href;
        env.backends.onnx.wasm.numThreads = 1;
    }
    onStage?.('download');
    // The upstream signed q8 encoder uses a ConvInteger kernel unavailable in our WASM build.
    const options = {revision: REVISION, dtype: 'uint8' as const, device: 'wasm' as const,
        progress_callback: ({status}: {status: string}) => {
            if (status === 'progress') onStage?.('download');
            if (status === 'done') onStage?.('load');
        },
    };
    const [model, processor] = await Promise.all([
        SamModel.from_pretrained(MODEL_ID, options), AutoProcessor.from_pretrained(MODEL_ID, options),
    ]);
    return {model, processor, RawImage};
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

export async function predictWithBrowserSam(
    blob: Blob, prompt: Prompt, onStage?: (stage: BrowserModelStage) => void,
): Promise<SegmentationResult[]> {
    if (!prompt.points?.length || prompt.bbox) throw new Error('此 SAM 模型支持点提示，请在目标上点击放置提示点。');
    if (!runtimePromise) runtimePromise = createRuntime(onStage).catch(error => {runtimePromise = undefined; throw error;});
    const {model, processor, RawImage} = await runtimePromise;
    const image = await RawImage.read(blob);
    const inputs = await processor(image, {
        input_points: [prompt.points],
        input_labels: [prompt.pointLabels || prompt.points.map(() => 1)],
    });
    onStage?.('infer');
    const output = await model(inputs);
    const samProcessor = processor as typeof processor & {
        post_process_masks: (masks: unknown, sizes: unknown, reshaped: unknown) => Promise<Array<{data: Uint8Array}>>;
    };
    const masks = await samProcessor.post_process_masks(output.pred_masks, inputs.original_sizes, inputs.reshaped_input_sizes);
    const scores = Array.from(output.iou_scores.data as Float32Array);
    const best = scores.reduce((index, score, i) => score > scores[index] ? i : index, 0);
    const size = image.width * image.height;
    const mask = (masks[0].data as Uint8Array).subarray(best * size, (best + 1) * size);
    const polygon = maskToPolygon(mask, image.width, image.height);
    if (polygon.length < 3) return [];
    const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
    return [{info: {id: 0, name: 'object', confidence: scores[best]},
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], mask: polygon}];
}
