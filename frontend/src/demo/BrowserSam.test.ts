import {AutoProcessor, RawImage, SamModel} from '@huggingface/transformers';
import {maskToPolygon, predictWithBrowserSam, prepareBrowserSam} from './BrowserSam';

jest.mock('@huggingface/transformers', () => ({
    SamModel: {from_pretrained: jest.fn()},
    AutoProcessor: {from_pretrained: jest.fn()},
    RawImage: {read: jest.fn()},
    env: {backends: {onnx: {}}, remoteHost: 'https://huggingface.co/', remotePathTemplate: '{model}/resolve/{revision}/'},
}));

describe('SAM mask conversion', () => {
    it('returns no polygon for an empty mask', () => {
        expect(maskToPolygon(new Uint8Array(100), 10, 10)).toEqual([]);
    });
    it('follows the largest connected component inside the image', () => {
        const mask = new Uint8Array(100);
        for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) mask[y * 10 + x] = 1;
        mask[0] = 1;
        const polygon = maskToPolygon(mask, 10, 10);
        expect(polygon.length).toBeGreaterThan(3);
        expect(polygon.every(([x, y]) => x >= 2 && x <= 8 && y >= 1 && y <= 6)).toBe(true);
    });
});

it('reuses prepared features for byte-identical images and replaces them for a different image', async () => {
    const makeBlob = (byte: number) => Object.assign(new Blob([Uint8Array.of(byte)], {type: 'image/webp'}), {
        arrayBuffer: async () => Uint8Array.of(byte).buffer,
    });
    const firstFeatures = {
        image_embeddings: {dispose: jest.fn()},
        image_positional_embeddings: {dispose: jest.fn()},
    };
    const nextFeatures = {
        image_embeddings: {dispose: jest.fn()},
        image_positional_embeddings: {dispose: jest.fn()},
    };
    const model = Object.assign(jest.fn().mockResolvedValue({pred_masks: {}, iou_scores: {data: new Float32Array([.9])}}), {
        get_image_embeddings: jest.fn().mockResolvedValueOnce(firstFeatures).mockResolvedValueOnce(nextFeatures),
    });
    const originalSizes = [[4, 3]], reshapedSizes = [[8, 6]];
    const pixelValues = {dispose: jest.fn()};
    const inputPoints = {dims: [1, 1, 1, 2]};
    const inputLabels = {dims: [1, 1, 1]};
    const imageProcessor = Object.assign(jest.fn().mockResolvedValue({
        pixel_values: pixelValues, original_sizes: originalSizes, reshaped_input_sizes: reshapedSizes,
    }), {
        reshape_input_points: jest.fn().mockReturnValue(inputPoints),
        add_input_labels: jest.fn().mockReturnValue(inputLabels),
        post_process_masks: jest.fn().mockResolvedValue([{data: new Uint8Array(12).fill(1)}]),
    });
    jest.mocked(SamModel.from_pretrained).mockResolvedValue(model as unknown as SamModel);
    jest.mocked(AutoProcessor.from_pretrained).mockResolvedValue({image_processor: imageProcessor} as never);
    jest.mocked(RawImage.read).mockResolvedValue({} as RawImage);

    const reportStage = jest.fn();
    await prepareBrowserSam(makeBlob(1), reportStage);
    expect(reportStage).toHaveBeenLastCalledWith('encode');
    expect(model.get_image_embeddings).toHaveBeenCalledTimes(1);
    expect(model).not.toHaveBeenCalled();
    reportStage.mockClear();
    await expect(predictWithBrowserSam(makeBlob(1), {points: [[1, 2]]}, reportStage)).resolves.toHaveLength(1);
    expect(reportStage.mock.calls).toEqual([['infer']]);
    await expect(predictWithBrowserSam(makeBlob(1), {points: [[2, 3]], pointLabels: [0]})).resolves.toHaveLength(1);
    expect(RawImage.read).toHaveBeenCalledTimes(1);
    expect(imageProcessor).toHaveBeenCalledTimes(1);
    expect(model.get_image_embeddings).toHaveBeenCalledTimes(1);
    expect(model).toHaveBeenNthCalledWith(2, {...firstFeatures, input_points: inputPoints, input_labels: inputLabels});
    expect(imageProcessor.reshape_input_points).toHaveBeenLastCalledWith([[[2, 3]]], originalSizes, reshapedSizes);
    expect(imageProcessor.add_input_labels).toHaveBeenLastCalledWith([[0]], inputPoints);
    expect(firstFeatures.image_embeddings.dispose).not.toHaveBeenCalled();

    await expect(predictWithBrowserSam(makeBlob(2), {points: [[1, 2]]})).resolves.toHaveLength(1);
    expect(model.get_image_embeddings).toHaveBeenCalledTimes(2);
    expect(model).toHaveBeenNthCalledWith(3, {...nextFeatures, input_points: inputPoints, input_labels: inputLabels});
    expect(firstFeatures.image_embeddings.dispose).toHaveBeenCalledTimes(1);
    expect(firstFeatures.image_positional_embeddings.dispose).toHaveBeenCalledTimes(1);
    expect(pixelValues.dispose).toHaveBeenCalledTimes(2);
});

it.each(['unsupported', 'success', 'initialization', 'encoding', 'decoding'] as const)(
    'selects an available encoder and returns a result when WebGPU is %s',
    async scenario => {
        const originalGpu = Object.getOwnPropertyDescriptor(navigator, 'gpu');
        if (scenario !== 'unsupported') Object.defineProperty(navigator, 'gpu', {configurable: true, value: {}});
        try {
            jest.resetModules();
            const {AutoProcessor: Processor, RawImage: Image, SamModel: Model, env} = await import('@huggingface/transformers');
            const {prepareBrowserSam: prepare, predictWithBrowserSam: predict} = await import('./BrowserSam');
            const makeModel = () => Object.assign(
                jest.fn().mockResolvedValue({pred_masks: {}, iou_scores: {data: new Float32Array([.9])}}),
                {get_image_embeddings: jest.fn().mockResolvedValue({
                    image_embeddings: {dispose: jest.fn()}, image_positional_embeddings: {dispose: jest.fn()},
                }), dispose: jest.fn().mockResolvedValue(undefined)},
            );
            const gpu = makeModel(), wasm = makeModel();
            if (scenario === 'encoding') gpu.get_image_embeddings.mockRejectedValueOnce(new Error('GPU encoder failed'));
            if (scenario === 'decoding') gpu.mockRejectedValueOnce(new Error('GPU result could not be decoded'));
            const locations: string[] = [];
            jest.mocked(Model.from_pretrained).mockImplementation(async (_id, options) => {
                locations.push(env.remoteHost);
                if (options.device === 'wasm') return wasm as unknown as SamModel;
                if (scenario === 'initialization') throw new Error('No GPU session');
                return gpu as unknown as SamModel;
            });
            const imageProcessor = Object.assign(jest.fn().mockResolvedValue({
                pixel_values: {dispose: jest.fn()}, original_sizes: [[4, 3]], reshaped_input_sizes: [[8, 6]],
            }), {
                reshape_input_points: jest.fn(), add_input_labels: jest.fn(),
                post_process_masks: jest.fn().mockResolvedValue([{data: new Uint8Array(12).fill(1)}]),
            });
            jest.mocked(Processor.from_pretrained).mockResolvedValue({image_processor: imageProcessor} as never);
            jest.mocked(Image.read).mockResolvedValue({} as RawImage);
            const image = Object.assign(new Blob(), {arrayBuffer: async () => Uint8Array.of(1).buffer});
            await prepare(image, undefined, true);
            await expect(predict(image, {points: [[1, 2]]}, undefined, true)).resolves.toHaveLength(1);
            await expect(predict(image, {points: [[2, 3]]}, undefined, true)).resolves.toHaveLength(1);

            const gpuConfig = {vision_encoder: 'webgpu', prompt_encoder_mask_decoder: 'wasm'};
            const devices = jest.mocked(Model.from_pretrained).mock.calls.map(([, options]) => options.device);
            expect(devices).toEqual(scenario === 'unsupported' ? ['wasm'] :
                scenario === 'success' ? [gpuConfig] :
                    scenario === 'initialization' ? [gpuConfig, gpuConfig, 'wasm'] : [gpuConfig, 'wasm']);
            const site = new URL('/models/sam/', self.location.origin).href;
            expect(locations).toEqual(scenario === 'initialization'
                ? [site, 'https://huggingface.co/', site] : devices.map(() => site));
            const selected = scenario === 'success' ? gpu : wasm;
            expect(selected.get_image_embeddings).toHaveBeenCalledTimes(1);
            expect(selected).toHaveBeenCalledTimes(2);
            if (scenario === 'encoding' || scenario === 'decoding') expect(gpu.dispose).toHaveBeenCalledTimes(1);
        } finally {
            if (originalGpu) Object.defineProperty(navigator, 'gpu', originalGpu);
            else Reflect.deleteProperty(navigator, 'gpu');
        }
    },
);

it('retries on Hugging Face after a failed same-origin load and releases the incomplete session', async () => {
    jest.resetModules();
    const {AutoProcessor: Processor, RawImage: Image, SamModel: Model, env} = await import('@huggingface/transformers');
    const {prepareBrowserSam: prepare} = await import('./BrowserSam');
    const hosts: Array<[string, string]> = [];
    const incomplete = {dispose: jest.fn().mockResolvedValue(undefined)};
    const model = {get_image_embeddings: jest.fn().mockResolvedValue({})};
    const processor = jest.fn().mockResolvedValue({
        pixel_values: {dispose: jest.fn()}, original_sizes: [[4, 3]], reshaped_input_sizes: [[8, 6]],
    });
    jest.mocked(Image.read).mockResolvedValue({} as RawImage);
    jest.mocked(Model.from_pretrained).mockImplementation(async () => {
        hosts.push([env.remoteHost, env.remotePathTemplate]);
        return (hosts.length === 1 ? incomplete : model) as unknown as SamModel;
    });
    jest.mocked(Processor.from_pretrained).mockRejectedValueOnce(new Error('Site returned HTTP 503'));
    jest.mocked(Processor.from_pretrained).mockResolvedValueOnce({image_processor: processor} as never);

    const image = Object.assign(new Blob(), {arrayBuffer: async () => Uint8Array.of(1).buffer});
    await expect(prepare(image)).resolves.toBeUndefined();
    expect(hosts).toEqual([
        [new URL('/models/sam/', self.location.origin).href, '{revision}/'],
        ['https://huggingface.co/', '{model}/resolve/{revision}/'],
    ]);
    expect(incomplete.dispose).toHaveBeenCalledTimes(1);
    expect(model.get_image_embeddings).toHaveBeenCalledTimes(1);
});
