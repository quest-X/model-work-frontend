import {useEffect, useRef, useState} from 'react';
import {store} from '../../../index';

/** Inference updates results without controlling video playback or position. */
export function useVideoInferenceFlow(videoId: string | undefined, inProgress: boolean,
    showResults: () => void, showStatistics: () => void): string | undefined {
    const [previewImageId, setPreviewImageId] = useState<string>();
    const running = useRef(false);
    const sequenceVideo = useRef<string>();
    const latestResult = useRef<string>();
    const callbacks = useRef({showResults, showStatistics});
    callbacks.current = {showResults, showStatistics};

    useEffect(() => {
        if (!inProgress) { sequenceVideo.current = undefined; return undefined; }
        if (!videoId || (sequenceVideo.current && sequenceVideo.current !== videoId)) return undefined;
        sequenceVideo.current = videoId;
        running.current = true;
        latestResult.current = undefined;
        setPreviewImageId(undefined);
        callbacks.current.showResults();
        const timer = setInterval(() => {
            if (latestResult.current) setPreviewImageId(latestResult.current);
        }, 250);
        return () => {
            clearInterval(timer);
            running.current = false;
        };
    }, [videoId, inProgress]);

    useEffect(() => {
        const frameReady = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (running.current && detail.videoId === videoId && detail.count > 0) latestResult.current = detail.imageId;
        };
        const complete = (event: Event) => {
            if (!running.current || !videoId) return;
            const detail = (event as CustomEvent).detail;
            const succeeded = detail.total > 0 &&
                detail.total === store.getState().video.activeVideo?.totalFrames &&
                detail.count === detail.total &&
                !detail.cancelled && !detail.failed;
            if (succeeded) {
                latestResult.current = undefined;
                setPreviewImageId(undefined);
                callbacks.current.showStatistics();
            }
        };
        window.addEventListener('videoInferenceFrame', frameReady);
        window.addEventListener('batchInferenceComplete', complete);
        return () => {
            window.removeEventListener('videoInferenceFrame', frameReady);
            window.removeEventListener('batchInferenceComplete', complete);
        };
    }, [videoId]);
    return previewImageId;
}
