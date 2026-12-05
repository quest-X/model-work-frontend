import React from 'react';
import {act, fireEvent, render, waitFor} from '@testing-library/react';
import VideoPlayer from '../VideoPlayer';
import {createVideoScrubPreview} from '../VideoScrubPreview';
import {Language} from '../../../../data/LanguageConfig';
import {EditorModel} from '../../../../staticModels/EditorModel';
import {EditorActions} from '../../../../logic/actions/EditorActions';

jest.mock('../VideoScrubPreview', () => ({createVideoScrubPreview: jest.fn()}));

jest.mock('../../../../logic/actions/EditorActions', () => ({EditorActions: {setActiveImage: jest.fn(), fullRender: jest.fn()}}));

beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(createVideoScrubPreview).mockReturnValue({find: () => undefined, dispose: jest.fn()});
    EditorModel.canvas = document.createElement('canvas');
    EditorModel.videoFrameImage = null;
    EditorModel.videoFrameCanvas = null;
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({clearRect: jest.fn(), drawImage: jest.fn()} as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(null));
    HTMLVideoElement.prototype.requestVideoFrameCallback = jest.fn(() => 1);
    HTMLVideoElement.prototype.cancelVideoFrameCallback = jest.fn();
});
afterEach(() => { jest.restoreAllMocks(); EditorModel.videoElement = null; EditorModel.videoFrameCanvas = null; EditorModel.videoFrameImage = null; EditorModel.canvas = null; });

it('uses authoritative fractional fps and frame count, supports one-frame seeks, and keeps play stable on callback changes', async () => {
    const metadata = jest.fn();
    const fps = 30000 / 1001;
    const props = {language: Language.ENGLISH, videoSrc: 'blob:original', currentTime: 0,
        currentFrame: 0, fps, totalFrames: 900, onLoadedMetadata: metadata, onFirstFrameDrawn: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 30.03}, videoWidth: {value: 2160}, videoHeight: {value: 4096}});
    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(metadata).toHaveBeenCalledWith(30.03, 900, fps, {width: 2160, height: 4096}));
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    view.rerender(<VideoPlayer {...props} currentFrame={1} currentTime={1 / fps}/>);
    expect(video.currentTime).toBeCloseTo(1 / fps);
    fireEvent.seeked(video);
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    const originalSizeCanvas = EditorModel.videoFrameCanvas;
    expect([originalSizeCanvas.width, originalSizeCanvas.height]).toEqual([2160, 4096]);
    await act(async () => { view.rerender(<VideoPlayer {...props} isPlaying/>); });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    await act(async () => { view.rerender(<VideoPlayer {...props} isPlaying onFirstFrameDrawn={jest.fn()}/>); });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
});

it('preserves portrait pixels when the first paused frame is drawn into a wide player', async () => {
    const view = render(<VideoPlayer language={Language.ENGLISH} videoSrc="blob:portrait"
        currentTime={0} currentFrame={0} fps={30} totalFrames={110}/>);
    const video = view.container.querySelector('video');
    const player = view.container.querySelector('.VideoPlayer');
    const canvas = view.container.querySelector<HTMLCanvasElement>('.VideoCanvas');
    jest.spyOn(player, 'getBoundingClientRect').mockReturnValue({width: 320, height: 160} as DOMRect);
    jest.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({width: 300, height: 150} as DOMRect);
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 110 / 30},
        videoWidth: {value: 1080}, videoHeight: {value: 1920}});

    fireEvent.loadedMetadata(video);

    await waitFor(() => expect([canvas.width, canvas.height]).toEqual([90, 160]));
});

it('draws each decoded playback frame into the same preview canvas used while paused', async () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:shared-preview', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 110, onTimeUpdate: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    const preview = view.container.querySelector<HTMLCanvasElement>('.VideoCanvas');
    const draw = jest.fn();
    jest.spyOn(preview, 'getContext').mockReturnValue({drawImage: draw} as unknown as CanvasRenderingContext2D);
    let paused = true;
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 110 / 30},
        videoWidth: {value: 1080}, videoHeight: {value: 1920}, paused: {get: () => paused}});

    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(draw).toHaveBeenCalled());
    jest.mocked(HTMLMediaElement.prototype.play).mockImplementation(async () => { paused = false; });
    await act(async () => view.rerender(<VideoPlayer {...props} isPlaying/>));
    const onFrame = jest.mocked(video.requestVideoFrameCallback).mock.lastCall[0];
    draw.mockClear();
    onFrame(0, {mediaTime: .6} as VideoFrameMetadata);

    expect(view.container.querySelector('.VideoCanvas')).toBe(preview);
    expect(draw).toHaveBeenCalledWith(video, 0, 0, preview.width, preview.height);
    expect(props.onTimeUpdate).toHaveBeenLastCalledWith(.6, 18);
});

it('does not cache a metadata-only black canvas and publishes the first decoded frame once', async () => {
    let readyState = 1;
    const firstFrame = jest.fn();
    const metadata = jest.fn();
    const view = render(<VideoPlayer language={Language.ENGLISH} videoSrc="blob:delayed-first-frame"
        currentTime={0} currentFrame={0} fps={30000 / 1001} totalFrames={182}
        onLoadedMetadata={metadata} onFirstFrameDrawn={firstFrame}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {get: () => readyState}, duration: {value: 6.08},
        videoWidth: {value: 3840}, videoHeight: {value: 2160}});
    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(metadata).toHaveBeenCalled());
    expect(firstFrame).not.toHaveBeenCalled();
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    readyState = 2;
    fireEvent.loadedData(video);
    expect(firstFrame).toHaveBeenCalledTimes(1);
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    expect([EditorModel.videoFrameCanvas.width, EditorModel.videoFrameCanvas.height]).toEqual([3840, 2160]);
    fireEvent.loadedData(video);
    expect(firstFrame).toHaveBeenCalledTimes(1);
});

it('finishes in-flight decoding and coalesces queued seeks to the newest target', async () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:seek', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, onFrameDrawn: jest.fn(), onTimeUpdate: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    let seeking = false;
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080}, seeking: {get: () => seeking}});
    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(EditorModel.videoFrameCanvas).not.toBeNull());
    const snapshot = EditorModel.videoFrameCanvas;
    const remove = jest.spyOn(video, 'removeEventListener');
    const assignTime = jest.spyOn(video, 'currentTime', 'set');
    view.rerender(<VideoPlayer {...props} currentFrame={30} currentTime={1}/>);
    view.rerender(<VideoPlayer {...props} currentFrame={60} currentTime={2}/>);
    view.rerender(<VideoPlayer {...props} currentFrame={90} currentTime={3}/>);
    expect(assignTime.mock.calls).toEqual([[1]]);
    expect(EditorModel.videoFrameCanvas).toBe(snapshot);
    jest.mocked(EditorActions.fullRender).mockClear();
    props.onFrameDrawn.mockClear();

    seeking = true;
    fireEvent.seeked(video);
    expect(EditorActions.fullRender).not.toHaveBeenCalled();
    seeking = false;
    fireEvent.timeUpdate(video);
    expect(props.onTimeUpdate).not.toHaveBeenCalled();
    fireEvent.seeked(video);
    expect(props.onFrameDrawn).not.toHaveBeenCalled();
    expect(EditorActions.fullRender).not.toHaveBeenCalled();
    expect(assignTime.mock.calls).toEqual([[1], [3]]);
    fireEvent.seeked(video);

    expect(props.onFrameDrawn.mock.calls).toEqual([[90]]);
    expect(EditorActions.fullRender).toHaveBeenCalledTimes(1);
    expect(EditorModel.videoFrameCanvas).toBe(snapshot);
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('seeked', expect.any(Function));
    view.unmount();
    expect(EditorModel.videoElement).toBeNull();
    expect(EditorModel.videoFrameCanvas).toBeNull();
    expect([snapshot.width, snapshot.height]).toEqual([0, 0]);
});

it('subscribes before assigning currentTime, including immediate seek completion', async () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:immediate-seek', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    let time = 0;
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080},
        currentTime: {get: () => time, set: value => { time = value; video.dispatchEvent(new Event('seeked')); }}});
    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(EditorModel.videoFrameCanvas).not.toBeNull());
    jest.mocked(EditorActions.fullRender).mockClear();
    view.rerender(<VideoPlayer {...props} currentFrame={60} currentTime={2}/>);
    expect(EditorActions.fullRender).toHaveBeenCalledTimes(1);
    expect(time).toBe(2);
});

it('discards queued seeks when the source changes', () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:old', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, onFrameDrawn: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080}});
    fireEvent.loadedMetadata(video);
    view.rerender(<VideoPlayer {...props} currentTime={1} currentFrame={30}/>);
    view.rerender(<VideoPlayer {...props} currentTime={3} currentFrame={90}/>);
    view.rerender(<VideoPlayer {...props} videoSrc="blob:new"/>);
    const assignTime = jest.spyOn(video, 'currentTime', 'set');
    props.onFrameDrawn.mockClear();
    fireEvent.seeked(video);
    expect(assignTime).not.toHaveBeenCalled();
    expect(props.onFrameDrawn).not.toHaveBeenCalled();
});

it('keeps the native last frame at EOF and still allows seeking away from it', async () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:ending', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 110, onPause: jest.fn(), onTimeUpdate: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    const duration = 3.669;
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: duration},
        videoWidth: {value: 1080}, videoHeight: {value: 1920},
        ended: {get: () => video.currentTime === duration}});
    fireEvent.loadedMetadata(video);
    await act(async () => view.rerender(<VideoPlayer {...props} isPlaying/>));
    video.currentTime = duration;
    props.onTimeUpdate.mockClear();
    const assignTime = jest.spyOn(video, 'currentTime', 'set');

    fireEvent.ended(video);
    fireEvent.ended(video);
    view.rerender(<VideoPlayer {...props} currentFrame={109} currentTime={109 / 30}/>);
    fireEvent.timeUpdate(video);
    expect(props.onPause).toHaveBeenCalledTimes(1);
    expect(props.onTimeUpdate.mock.calls).toEqual([[duration, 109]]);
    expect(assignTime).not.toHaveBeenCalled();

    view.rerender(<VideoPlayer {...props} currentFrame={90} currentTime={3}/>);
    expect(video.currentTime).toBe(3);
    fireEvent.seeked(video);
    await act(async () => view.rerender(<VideoPlayer {...props} currentFrame={90} currentTime={3} isPlaying/>));
    expect(assignTime.mock.calls).toEqual([[3]]);
});

it('starts playback at the latest drag target and removes the paused seek handler', async () => {
    const props = {language: Language.ENGLISH, videoSrc: 'blob:seek-play', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, onFrameDrawn: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080}});
    fireEvent.loadedMetadata(video);
    view.rerender(<VideoPlayer {...props} currentTime={1} currentFrame={30}/>);
    view.rerender(<VideoPlayer {...props} currentTime={3} currentFrame={90}/>);
    expect(video.currentTime).toBe(1);
    await act(async () => view.rerender(<VideoPlayer {...props} currentTime={3} currentFrame={90} isPlaying/>));
    expect(video.currentTime).toBe(3);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    props.onFrameDrawn.mockClear();
    fireEvent.seeked(video);
    expect(props.onFrameDrawn).not.toHaveBeenCalled();
});

it('shows decoded scrub previews and gives the release position priority during playback', async () => {
    const scrubFrameRef = {current: null as number | null};
    const props = {language: Language.ENGLISH, videoSrc: 'blob:playing-seek', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, onFrameDrawn: jest.fn(), scrubFrameRef};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    let paused = true;
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080}, paused: {get: () => paused}});
    fireEvent.loadedMetadata(video);
    paused = false;
    props.onFrameDrawn.mockClear();
    await act(async () => view.rerender(<VideoPlayer {...props} isPlaying/>));
    const assignTime = jest.spyOn(video, 'currentTime', 'set');
    view.rerender(<VideoPlayer {...props} currentTime={1} currentFrame={30} isPlaying/>);
    expect(assignTime).not.toHaveBeenCalled();

    scrubFrameRef.current = 90;
    view.rerender(<VideoPlayer {...props} isPlaying playbackSeek={{frame: 90}}/>);
    scrubFrameRef.current = 120;
    view.rerender(<VideoPlayer {...props} isPlaying playbackSeek={{frame: 120}}/>);
    expect(assignTime.mock.calls).toEqual([[3]]);
    fireEvent.seeked(video);
    expect(props.onFrameDrawn).not.toHaveBeenCalled();

    scrubFrameRef.current = 121;
    view.rerender(<VideoPlayer {...props} isPlaying playbackSeek={{frame: 121}}/>);
    fireEvent.seeked(video);
    expect(props.onFrameDrawn.mock.calls).toEqual([[120]]);

    scrubFrameRef.current = null;
    const target = {frame: 60, commit: true};
    view.rerender(<VideoPlayer {...props} isPlaying playbackSeek={target}/>);
    expect(assignTime.mock.calls).toEqual([[3], [4], [121 / 30], [2]]);
    fireEvent.seeked(video);
    view.rerender(<VideoPlayer {...props} currentTime={2.1} currentFrame={63} isPlaying playbackSeek={target}/>);
    expect(assignTime.mock.calls).toEqual([[3], [4], [121 / 30], [2]]);
    expect(props.onFrameDrawn.mock.calls).toEqual([[120], [60]]);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
});

it.each([true, false])('paints cached frames before native seek and restores playback state %s at release', async isPlaying => {
    const preview = document.createElement('canvas');
    jest.mocked(createVideoScrubPreview).mockReturnValue({
        find: frame => ({frame: frame - 1, canvas: preview}),
        dispose: jest.fn(),
    });
    const scrubFrameRef = {current: null as number | null};
    const onScrubFrameRef = {current: null as ((frame: number) => void) | null};
    const onFrameDrawn = jest.fn();
    const props = {language: Language.ENGLISH, videoSrc: 'blob:cached-preview', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, isPlaying, scrubFrameRef, onScrubFrameRef, onFrameDrawn};
    let paused = true;
    jest.mocked(HTMLMediaElement.prototype.play).mockImplementation(async () => { paused = false; });
    jest.mocked(HTMLMediaElement.prototype.pause).mockImplementation(() => { paused = true; });
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 3840}, videoHeight: {value: 2160}, paused: {get: () => paused}});
    await act(async () => { fireEvent.loadedMetadata(video); });
    const frameCanvas = view.container.querySelector<HTMLCanvasElement>('.VideoCanvas');
    const draw = jest.mocked(frameCanvas.getContext('2d').drawImage);
    const time = jest.spyOn(video, 'currentTime', 'set');
    draw.mockClear();

    for (const frame of [90, 18, 125]) {
        scrubFrameRef.current = frame;
        onScrubFrameRef.current(frame);
        expect(onFrameDrawn).toHaveBeenLastCalledWith(frame - 1, true);
    }
    expect(draw.mock.calls.map(([image]) => image)).toEqual([preview, preview, preview]);
    expect(time).not.toHaveBeenCalled();
    expect(video.paused).toBe(true);

    scrubFrameRef.current = null;
    await act(async () => view.rerender(<VideoPlayer {...props} playbackSeek={{frame: 51, commit: true}}/>));
    expect(time).toHaveBeenCalledTimes(1);
    expect(video.currentTime).toBe(51 / 30);
    fireEvent.seeked(video);
    expect(onFrameDrawn).toHaveBeenLastCalledWith(51);
    expect(video.paused).toBe(!isPlaying);
});

it('pauses immediately while play is pending and never restarts callbacks from the cancelled play', async () => {
    let resolvePlay: () => void;
    let paused = true;
    jest.mocked(HTMLMediaElement.prototype.play).mockImplementation(() => {
        paused = false;
        return new Promise(resolve => { resolvePlay = resolve; });
    });
    jest.mocked(HTMLMediaElement.prototype.pause).mockImplementation(() => { paused = true; });
    const props = {language: Language.ENGLISH, videoSrc: 'blob:pending-play', currentTime: 0,
        currentFrame: 0, fps: 30, totalFrames: 182, onTimeUpdate: jest.fn()};
    const view = render(<VideoPlayer {...props}/>);
    const video = view.container.querySelector('video');
    Object.defineProperties(video, {readyState: {value: 2}, duration: {value: 182 / 30},
        videoWidth: {value: 1920}, videoHeight: {value: 1080}, paused: {get: () => paused}});
    fireEvent.loadedMetadata(video);
    await waitFor(() => expect(EditorModel.videoFrameCanvas).not.toBeNull());
    view.rerender(<VideoPlayer {...props} isPlaying/>);
    expect(paused).toBe(false);
    view.rerender(<VideoPlayer {...props} isPlaying={false}/>);
    expect(paused).toBe(true);
    await act(async () => { resolvePlay(); });
    expect(HTMLVideoElement.prototype.requestVideoFrameCallback).not.toHaveBeenCalled();
    expect(props.onTimeUpdate).not.toHaveBeenCalled();
});
