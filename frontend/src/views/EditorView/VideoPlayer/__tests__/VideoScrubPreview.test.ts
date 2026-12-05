import {createBrowserVideoDecoder, releaseBrowserVideoDecoder} from '../../../../logic/actions/BrowserVideoFrameCapture';
import {createVideoScrubPreview} from '../VideoScrubPreview';

jest.mock('../../../../logic/actions/BrowserVideoFrameCapture', () => ({
    createBrowserVideoDecoder: jest.fn(),
    releaseBrowserVideoDecoder: jest.fn(),
}));

it.each([
    {deviceMemory: 4, duration: 6.08, frameCount: 182, expectedSamples: 46, budget: 128},
    {deviceMemory: 8, duration: 6.08, frameCount: 182, expectedSamples: 92, budget: 256},
    {deviceMemory: 8, duration: 12, frameCount: 360, expectedSamples: 46, budget: 128},
    {deviceMemory: undefined, duration: 6.08, frameCount: 182, expectedSamples: 46, budget: 128},
])('keeps the playback raster intact with a $budget MiB budget on $deviceMemory GB for $duration s', async ({
    deviceMemory, duration, frameCount, expectedSamples, budget,
}) => {
    const memory = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory');
    Object.defineProperty(navigator, 'deviceMemory', {configurable: true, value: deviceMemory});
    const video = document.createElement('video');
    const request = jest.fn<number, [VideoFrameRequestCallback]>(() => 1);
    const original = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {configurable: true, value: request});
    Object.defineProperties(video, {
        videoWidth: {value: 3840},
        videoHeight: {value: 2160},
        cancelVideoFrameCallback: {value: jest.fn()},
    });
    jest.spyOn(video, 'play').mockResolvedValue();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: jest.fn()} as unknown as CanvasRenderingContext2D);
    jest.mocked(createBrowserVideoDecoder).mockReturnValue({video, ready: Promise.resolve(video)});

    try {
        const playbackRaster = {width: 1086, height: 611};
        const cache = createVideoScrubPreview('blob:dog', 30, duration, playbackRaster);
        await Promise.resolve();

        for (let frame = 0; frame < frameCount; frame++) {
            request.mock.lastCall[0](0, {mediaTime: frame / 30} as VideoFrameMetadata);
        }
        const previews = new Set<HTMLCanvasElement>();
        for (let frame = 0; frame < frameCount; frame++) {
            const preview = cache.find(frame, () => true);
            if (preview) previews.add(preview.canvas);
        }

        expect(previews.size).toBe(expectedSamples);
        for (const canvas of previews) expect(canvas).toMatchObject(playbackRaster);
        const bytes = Array.from(previews).reduce((total, canvas) => total + 4 * canvas.width * canvas.height, 0);
        expect(bytes).toBeLessThanOrEqual(budget * 1024 * 1024);

        cache.dispose();
        expect(releaseBrowserVideoDecoder).toHaveBeenCalledWith(video);
        expect(Array.from(previews).every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true);
        expect(cache.find(0, () => true)).toBeUndefined();
    } finally {
        jest.restoreAllMocks();
        if (original) Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', original);
        else Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
        if (memory) Object.defineProperty(navigator, 'deviceMemory', memory);
        else Reflect.deleteProperty(navigator, 'deviceMemory');
    }
});
