import {yieldToBrowser} from '../../demo/BrowserModelStage';

export function createBrowserVideoDecoder(src: string) {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    const ready = new Promise<HTMLVideoElement>((resolve, reject) => {
        const finish = (error?: Error) => {
            window.clearTimeout(timer);
            video.removeEventListener('loadeddata', loaded);
            video.removeEventListener('error', failed);
            if (error) reject(error);
            else resolve(video);
        };
        const loaded = () => finish();
        const failed = () => finish(new Error('无法解码视频帧'));
        const timer = window.setTimeout(() => finish(new Error('视频帧解码超时')), 10000);
        video.addEventListener('loadeddata', loaded);
        video.addEventListener('error', failed);
        video.src = src;
        if (video.readyState >= 2) loaded();
        else video.load();
    });
    return {video, ready};
}

export function releaseBrowserVideoDecoder(video: HTMLVideoElement): void {
    video.removeAttribute('src');
    video.load();
}

export async function captureVideoFramesInBackground(
    source: HTMLVideoElement | null,
    frameIndices: number[],
    fps: number,
    isCancelled: () => boolean,
    onProgress: (index: number, frameIndex: number) => void,
): Promise<Array<Blob | null>> {
    const src = source?.currentSrc || source?.src;
    if (!src || frameIndices.length === 0 || isCancelled()) return frameIndices.map(() => null);

    // Limit decoder memory using browser hints and source resolution.
    const {hardwareConcurrency, deviceMemory} = navigator as Navigator & {deviceMemory?: number};
    const pixels = source.videoWidth * source.videoHeight;
    const canParallelize = hardwareConcurrency >= 8 && (deviceMemory ?? 0) >= 8
        && pixels > 0 && pixels <= 1920 * 1080;
    const decoderCount = canParallelize && source.paused && frameIndices.length >= 48 ? 2 : 1;
    const chunkSize = Math.ceil(frameIndices.length / decoderCount);
    let completed = 0;
    const reportFrame = (_index: number, frameIndex: number) => {
        completed++;
        if (completed === 1 || completed % 5 === 0 || completed === frameIndices.length) {
            onProgress(completed - 1, frameIndex);
        }
    };

    const chunks = Array.from({length: decoderCount}, (_, index) =>
        frameIndices.slice(index * chunkSize, (index + 1) * chunkSize)
    );
    const captured = await Promise.all(chunks.map(chunk =>
        captureVideoChunk(src, chunk, fps, isCancelled, reportFrame)
    ));
    return captured.flat();
}

async function captureVideoChunk(
    src: string,
    frameIndices: number[],
    fps: number,
    isCancelled: () => boolean,
    onProgress: (index: number, frameIndex: number) => void,
): Promise<Array<Blob | null>> {
    const {video, ready} = createBrowserVideoDecoder(src);
    try {
        return await captureBrowserVideoFrames(await ready, frameIndices, fps, isCancelled, onProgress);
    } catch (error) {
        console.warn('[Capture] Background video decoder failed:', error);
        return frameIndices.map(() => null);
    } finally {
        releaseBrowserVideoDecoder(video);
    }
}

async function captureFrameToBlob(
    video: HTMLVideoElement,
    ctx: CanvasRenderingContext2D | null,
    canvas: HTMLCanvasElement
): Promise<Blob> {
    if (!ctx) throw new Error('Video capture canvas unavailable');
    if (video.readyState < 2) throw new Error('Video not ready');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    // 用 JPEG q=0.9 编码:体积约为 PNG 的 1/5,主线程编码耗时降低 ~70%,通用目标检测精度无感差异
    // 注意:缺陷检测/OCR 等对压缩敏感的任务请单独走 PNG 通道
    return new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/jpeg', 0.9);
    });
}

function seekVideoToTimeForCapture(video: HTMLVideoElement, time: number): Promise<void> {
    const atTarget = () => Math.abs(video.currentTime - time) < 0.001;
    const frameReady = () => !video.seeking && atTarget() && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    if (frameReady()) return Promise.resolve();

    return new Promise<void>((resolve, reject) => {
        const readyEvents = ['seeked', 'loadeddata', 'canplay'];
        const finish = (error?: unknown) => {
            clearTimeout(timer);
            readyEvents.forEach(event => video.removeEventListener(event, check));
            video.removeEventListener('error', fail);
            if (error) reject(error);
            else resolve();
        };
        const check = () => {
            if (frameReady()) finish();
        };
        const fail = () => finish(new Error(`Failed to decode video at ${time.toFixed(3)}s`));
        const timer = setTimeout(() => finish(new Error(`Video seek timed out at ${time.toFixed(3)}s`)), 5000);

        readyEvents.forEach(event => video.addEventListener(event, check));
        video.addEventListener('error', fail);
        try {
            if (!atTarget()) video.currentTime = time;
        } catch (error) {
            finish(error);
        }
    });
}

/** Shared browser-video capture for detection and segmentation batches. */
export async function encodeVideoFrameInWorker(video: HTMLVideoElement,
    onSnapshot?: () => void | Promise<unknown>): Promise<Blob | null> {
    // Save the decoded frame immediately, then do the canvas readback and JPEG encoding in the worker.
    let bitmap: ImageBitmap | undefined;
    try {
        bitmap = await createImageBitmap(video);
        const waitBeforeEncoding = onSnapshot?.();
        if (waitBeforeEncoding) await waitBeforeEncoding;
        const {runBrowserYolo} = await import('../../demo/BrowserYoloClient');
        return await runBrowserYolo({kind: 'encode-depth-frame', bitmap});
    } catch {
        return null;
    } finally {
        bitmap?.close();
    }
}

// eslint-disable-next-line complexity -- Capture keeps seek, retry and decoder fallback in a single loop.
export async function captureBrowserVideoFrames(
    video: HTMLVideoElement,
    frameIndices: number[],
    fps: number,
    isCancelled: () => boolean,
    onProgress: (index: number, frameIndex: number) => void,
    encodeInWorker = false,
    onSnapshot?: () => void | Promise<unknown>,
): Promise<Array<Blob | null>> {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const capturedBlobs: Array<Blob | null> = new Array(frameIndices.length).fill(null);
    try {
        const ctx = canvas.getContext('2d');
        for (let i = 0; i < frameIndices.length; i++) {
            if (isCancelled()) break;
            const frameIdx = frameIndices[i];
            // Media timestamps can round down across a frame boundary.
            const time = frameIdx / fps + (frameIdx > 0 ? Math.min(0.001, 0.25 / fps) : 0);
            const seekTime = Number.isFinite(video.duration) ? Math.min(time, video.duration) : time;
            await yieldToBrowser();

            for (let attempt = 0; attempt < 4 && !isCancelled(); attempt++) {
                try {
                    await seekVideoToTimeForCapture(video, seekTime);
                    if (isCancelled()) break;
                    const encoded = encodeInWorker ? await encodeVideoFrameInWorker(video, onSnapshot) : null;
                    if (!isCancelled()) {
                        if (encoded) capturedBlobs[i] = encoded;
                        else if (onSnapshot && encodeInWorker) {
                            // The shared decoder may already be seeking to the next frame.
                            const src = video.currentSrc || video.src;
                            const [fallback] = await captureVideoChunk(src, [frameIdx], fps, isCancelled, () => undefined);
                            capturedBlobs[i] = fallback;
                        } else capturedBlobs[i] = await captureFrameToBlob(video, ctx, canvas);
                    }
                    break;
                } catch (err) {
                    console.warn(`[Capture] Frame ${frameIdx} attempt ${attempt + 1} failed:`, err);
                    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
                }
            }
            if (!isCancelled()) onProgress(i, frameIdx);
        }
        return capturedBlobs;
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}
