import type {ISize} from '../../../interfaces/ISize';
import {createBrowserVideoDecoder, releaseBrowserVideoDecoder} from '../../../logic/actions/BrowserVideoFrameCapture';

export interface ScrubPreviewFrame {
    frame: number;
    canvas: HTMLCanvasElement;
}

/**
 * Decode once in order to build small, independently drawable preview frames.
 * Keep this work bounded for local clips without a pre-generated preview track.
 */
export function createVideoScrubPreview(src: string, fps: number, duration: number, {width, height}: ISize) {
    const frames = new Map<number, ScrubPreviewFrame>();
    // Short clips can keep denser native-resolution samples on higher-memory devices.
    const deviceMemory = (navigator as Navigator & {deviceMemory?: number}).deviceMemory ?? 0;
    const budgetMiB = duration <= 8 && deviceMemory >= 8 ? 256 : 128;
    const cacheSlots = Math.min(150, Math.floor(budgetMiB * 1024 * 1024 / (4 * width * height)));
    const step = Math.max(1, Math.ceil((fps * duration - 1) / Math.max(1, cacheSlots - 1)), Math.round(fps / 15));
    let disposed = false;
    let stop: (() => void) | undefined;

    if (cacheSlots >= 2 && duration > 0 && duration <= 15 && typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function') {
        const {video, ready} = createBrowserVideoDecoder(src);
        let callback: number | undefined;
        const finish = () => {
            if (!stop) return;
            stop = undefined;
            if (callback !== undefined) video.cancelVideoFrameCallback(callback);
            video.removeEventListener('ended', finish);
            video.removeEventListener('error', finish);
            releaseBrowserVideoDecoder(video);
        };
        stop = finish;
        video.addEventListener('ended', finish);
        video.addEventListener('error', finish);
        ready.then(async () => {
            if (disposed) return;
            const capture = (_now: number, {mediaTime}: VideoFrameMetadata) => {
                const frame = Math.round(mediaTime * fps);
                const slot = Math.round(frame / step);
                const previous = frames.get(slot);
                if (slot < cacheSlots && (!previous || Math.abs(frame - slot * step) < Math.abs(previous.frame - slot * step))) {
                    const canvas = previous?.canvas ?? document.createElement('canvas');
                    if (!previous) {
                        canvas.width = width;
                        canvas.height = height;
                    }
                    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
                    frames.set(slot, {frame, canvas});
                }
                callback = video.requestVideoFrameCallback(capture);
            };
            callback = video.requestVideoFrameCallback(capture);
            video.playbackRate = 2;
            await video.play();
        }).catch(finish);
    }

    return {
        find(frame: number, isPlayable: (frame: number) => boolean) {
            const slot = Math.round(frame / step);
            let best: ScrubPreviewFrame | undefined;
            for (let offset = -1; offset <= 1; offset++) {
                const candidate = frames.get(slot + offset);
                if (candidate && isPlayable(candidate.frame) && Math.abs(candidate.frame - frame) <= Math.min(step, 3) &&
                    (!best || Math.abs(candidate.frame - frame) < Math.abs(best.frame - frame))) {
                    best = candidate;
                }
            }
            return best;
        },
        dispose() {
            disposed = true;
            stop?.();
            for (const {canvas} of frames.values()) {
                canvas.width = 0;
                canvas.height = 0;
            }
            frames.clear();
        },
    };
}
