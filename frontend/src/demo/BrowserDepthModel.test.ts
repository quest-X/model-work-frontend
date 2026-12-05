import {predictMetricDepth, visualizeDepth} from './BrowserDepthModel';
import {loadBrowserOrt} from './BrowserYoloOrt';

jest.mock('./BrowserYoloOrt', () => ({loadBrowserOrt: jest.fn()}));
jest.mock('@ultralytics/yolo', () => ({annotate: jest.fn()}), {virtual: true});

it('retries a failed WebGPU inference on WASM and keeps using WASM for the batch', async () => {
    const originalCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
    const originalBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
    const originalGpu = Object.getOwnPropertyDescriptor(navigator, 'gpu');
    const context = {drawImage: jest.fn(), getImageData: () => ({data: new Uint8ClampedArray(768 * 768 * 4)})};
    const png = new Blob(['depth']);
    Object.defineProperty(globalThis, 'OffscreenCanvas', {configurable: true,
        value: jest.fn(() => ({getContext: () => context, convertToBlob: async () => png}))});
    Object.defineProperty(globalThis, 'createImageBitmap', {configurable: true,
        value: async () => ({width: 2, height: 2, close: jest.fn()})});
    Object.defineProperty(navigator, 'gpu', {configurable: true, value: {}});
    const gpu = {run: jest.fn().mockRejectedValue(new Error('Device lost')), release: jest.fn().mockResolvedValue(undefined)};
    const cpu = {run: jest.fn().mockResolvedValue({depth: {
        dims: [1, 2, 2], data: new Float32Array([1, 2, 3, 4]), dispose: jest.fn(),
    }})};
    const runtime = (session: typeof gpu | typeof cpu) => ({
        Tensor: jest.fn(() => ({dispose: jest.fn()})),
        InferenceSession: {create: jest.fn().mockResolvedValue({
            ...session, inputNames: ['image'], outputNames: ['depth'],
        })},
    });
    const wasmRuntime = runtime(cpu);
    const gpuRuntime = runtime(gpu);
    const ort = jest.mocked(loadBrowserOrt);
    ort.mockImplementation(async provider => {
        const selected = provider === 'webgpu' ? gpuRuntime : wasmRuntime;
        return selected as unknown as Awaited<ReturnType<typeof loadBrowserOrt>>;
    });
    try {
        const predict = () => predictMetricDepth(new Blob(['frame']), 'yolo26n-depth.onnx', .65, jest.fn());
        await expect(predict()).resolves.toMatchObject({depthExecutionProvider: 'wasm', depth_range: [1, 4]});
        await expect(predict()).resolves.toMatchObject({depthExecutionProvider: 'wasm'});
        expect(ort.mock.calls).toEqual([['webgpu'], ['wasm']]);
        expect(gpuRuntime.InferenceSession.create).toHaveBeenCalledWith('/models/yolo26n-depth.onnx',
            {executionProviders: ['webgpu', 'wasm']});
        expect(gpu.run).toHaveBeenCalledTimes(1);
        expect(gpu.release).toHaveBeenCalledTimes(1);
        expect(cpu.run).toHaveBeenCalledTimes(2);
    } finally {
        for (const [target, key, original] of [
            [globalThis, 'OffscreenCanvas', originalCanvas], [globalThis, 'createImageBitmap', originalBitmap],
            [navigator, 'gpu', originalGpu],
        ] as const) {
            if (original) Object.defineProperty(target, key, original);
            else Reflect.deleteProperty(target, key);
        }
    }
});


it.each([
    ['all invalid', [0, -0, -1, NaN, Infinity, -Infinity]],
    ['one valid depth', [0, NaN, .5]],
    ['repeated depths', [7, 7, 0, 7, NaN]],
    ['near and far outliers', [10000, 0, 1e-25, ...Array.from({length: 512}, (_, i) => 1 + (i * 31 % 67) / 10)]],
    ['descending depths', Array.from({length: 1001}, (_, i) => (1001 - i) / 80)],
    ['values in one histogram bucket', [0, Infinity, ...Array.from({length: 241}, (_, i) => 1 + i / 1048576)]],
    ['smallest and largest finite positives', [2 ** -149, (2 - 2 ** -23) * 2 ** 127, 0, -0, -Infinity, NaN]],
] as const)('matches the sorted depth and color reference for %s', (_, values) => {
    const backing = new Float32Array(values.length + 2).fill(42);
    const meters = backing.subarray(1, -1);
    meters.set(values);
    const sorted = meters.filter(value => Number.isFinite(value) && value > 0).sort();
    const result = visualizeDepth(meters);
    if (!sorted.length) {
        expect(result).not.toHaveProperty('depth_range');
        expect(result.depthSamples.every(value => value === 0)).toBe(true);
        expect(result.depth.every(value => value === 0)).toBe(true);
        return;
    }

    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const low = 1 / sorted[Math.floor((sorted.length - 1) * .98)];
    const high = 1 / sorted[Math.floor((sorted.length - 1) * .02)];
    expect(result.depth_range).toEqual([min, max]);
    const expectedDepth = new Uint16Array(meters.length);
    const expectedColors = new Uint8Array(meters.length * 4);
    for (const [index, value] of meters.entries()) {
        if (!Number.isFinite(value) || value <= 0) continue;
        expectedDepth[index] = max > min ? 1 + Math.round((value - min) / (max - min) * 65534) : 1;
        const t = high > low ? Math.max(0, Math.min(1, (1 / value - low) / (high - low))) : 0;
        const rgb = [3, 2, 1].map(center => Math.round(255 * Math.max(0, Math.min(1, 1.5 - Math.abs(4 * t - center)))));
        expectedColors.set([...rgb, 255], index * 4);
    }
    expect(result.depthSamples).toEqual(expectedDepth);
    expect(result.depth).toEqual(expectedColors);
    expect(meters).toEqual(Float32Array.from(values));
});
