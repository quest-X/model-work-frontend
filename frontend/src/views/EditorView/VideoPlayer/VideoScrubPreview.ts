import {createBrowserVideoDecoder, releaseBrowserVideoDecoder} from '../../../logic/actions/BrowserVideoFrameCapture';

export interface ScrubPreviewFrame {
    frame: number;
    canvas: HTMLCanvasElement;
}

/**
 * Decode once in order to build small, independently drawable preview frames.
 * Keep this work bounded for local clips without a pre-generated preview track.
 */
export function createVideoScrubPreview(src: string, fps: number, duration: number) {
    const frames = new Map<number, ScrubPreviewFrame>();
    const step = Math.max(1, Math.round(fps / 10));
    let disposed = false;
    let stop: (() => void) | undefined;

    if (duration > 0 && duration <= 15 && typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function') {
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
            const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
            const capture = (_now: number, {mediaTime}: VideoFrameMetadata) => {
                const frame = Math.round(mediaTime * fps);
                const slot = Math.round(frame / step);
                const previous = frames.get(slot);
                if (!previous || Math.abs(frame - slot * step) < Math.abs(previous.frame - slot * step)) {
                    const canvas = previous?.canvas ?? document.createElement('canvas');
                    if (!previous) {
                        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
                        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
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
                if (candidate && isPlayable(candidate.frame) && Math.abs(candidate.frame - frame) <= step &&
                    (!best || Math.abs(candidate.frame - frame) < Math.abs(best.frame - frame))) {
                    best = candidate;
                }
            }
            return best;
        },
        dispose() {
            disposed = true;
            stop?.();
            frames.clear();
        },
    };
}
