/**
 * VideoPlayer — raw_browser_mode playback component
 *
 * This component implements the "raw_browser_mode" video playback path:
 * The video element decodes frames. One canvas displays them in both playback
 * and pause so HDR sources keep the same tone mapping.
 *
 * This is the default preview path when the original video is available;
 * backend sessions still provide full-resolution frames for annotation inference.
 *
 * Counterpart: FramePlayer.tsx implements "fast_ffmpeg_mode" (FFmpeg-extracted
 * JPEG sequence playback). The switch between the two lives in VideoEditor.tsx.
 *
 * @see VideoPlaybackMode in data/enums/VideoPlaybackMode.ts
 */
import React, { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import './VideoPlayer.scss';
import { ISize } from '../../../interfaces/ISize';
import { Language, LanguageConfig } from '../../../data/LanguageConfig';
import { EditorModel } from '../../../staticModels/EditorModel';
import {EditorActions} from '../../../logic/actions/EditorActions';
import {createVideoScrubPreview} from './VideoScrubPreview';

interface IProps {
    language: Language;
    videoSrc: string; // 视频源
    currentTime: number; // 当前时间
    currentFrame: number; // 当前帧
    playbackSeek?: {frame: number; commit?: boolean};
    scrubFrameRef?: React.RefObject<number | null>;
    onScrubFrameRef?: React.MutableRefObject<((frame: number, commit?: boolean) => void) | null>;
    forwardResumeTimeRef?: React.MutableRefObject<number | null>;
    totalFrames?: number;
    fps: number; // 帧率
    size?: ISize; // 播放器大小
    onTimeUpdate?: (time: number, frame: number) => void; // 时间更新回调
    onLoadedMetadata?: (duration: number, frames: number, fps: number, videoSize: ISize) => void; // 视频加载完成回调
    onPlay?: () => void; // 播放回调
    onPause?: () => void; // 暂停回调
    onPlayPause?: () => void; // 统一的播放/暂停切换回调
    isPlaying?: boolean; // 外部控制播放状态
    defaultMuted?: boolean; // 默认是否静音
    onFirstFrameDrawn?: (canvas: HTMLCanvasElement) => void; // 第一帧绘制完成回调
    onFrameDrawn?: (frame: number, preview?: boolean) => void;
    frameForPlayback?: (frame: number, direction: 1 | -1) => number;
    processingProgress?: number; // 视频处理进度 (0-100)
}

const isAbortError = (cause: unknown): boolean =>
    typeof cause === 'object' && cause !== null && Reflect.get(cause, 'name') === 'AbortError';

const renderPausedFrame = (video: HTMLVideoElement, canvas: HTMLCanvasElement): void => {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    EditorModel.videoFrameCanvas = canvas;
    // The image retains video-resolution geometry; the canvas owns the current pixels.
    const image = EditorModel.videoFrameImage;
    if (!image || image.width !== video.videoWidth || image.height !== video.videoHeight) {
        EditorModel.videoFrameImage = new Image(video.videoWidth, video.videoHeight);
    }
    EditorActions.setActiveImage(EditorModel.videoFrameImage);
    if (EditorModel.canvas) EditorActions.fullRender();
};

const VideoPlayer: React.FC<IProps> = ({
    language,
    videoSrc,
    currentTime,
    currentFrame,
    playbackSeek,
    scrubFrameRef,
    onScrubFrameRef,
    forwardResumeTimeRef,
    fps,
    totalFrames: sourceTotalFrames,
    size,
    onTimeUpdate,
    onLoadedMetadata,
    onPause,
    onPlayPause,
    isPlaying = false,
    defaultMuted = true, // 默认静音
    onFirstFrameDrawn,
    onFrameDrawn,
    frameForPlayback,
    processingProgress = 0
}) => {
    const texts = LanguageConfig[language];
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const focusableElementRef = useRef<HTMLDivElement>(null); // 用于接收焦点的元素
    const [videoDuration, setVideoDuration] = useState(0);
    const [videoSize, setVideoSize] = useState<ISize>({ width: 0, height: 0 });
    const [isVideoLoaded, setIsVideoLoaded] = useState(false);
    const [isFpsDetecting, setIsFpsDetecting] = useState(false); // 帧率检测中
    const requestRef = useRef<number>();
    const [detectedFps, setDetectedFps] = useState<number>(fps || 60);
    const videoFrameCallbackIdRef = useRef<number>();
    const playPromiseRef = useRef<Promise<void> | null>(null); // 跟踪 play() Promise
    const hasEndedRef = useRef(false);
    const firstFrameDrawnRef = useRef<boolean>(false); // 跟踪第一帧是否已绘制
    const totalFramesRef = useRef<number>(0); // 整数总帧数，避免从 duration 浮点重算

    // Ref 模式：存储最新的 onTimeUpdate 回调，每次渲染同步。
    // 这使得 updateVideoFrame 的 useCallback 身份稳定（仅依赖 detectedFps），
    // 避免 play effect 因 onTimeUpdate 变化而每帧重启 rVFC 循环。
    const onFirstFrameDrawnRef = useRef(onFirstFrameDrawn);
    onFirstFrameDrawnRef.current = onFirstFrameDrawn;
    const pausedFrameRef = useRef<HTMLCanvasElement | null>(null);
    const pendingSeekedRef = useRef<(() => void) | null>(null);
    const seekTargetRef = useRef<number | null>(null);
    const previewCacheRef = useRef<ReturnType<typeof createVideoScrubPreview>>();
    const previewFrameRef = useRef<number | null>(null);
    const pausedForPreviewRef = useRef(false);
    const scrubOriginTimeRef = useRef<number | null>(null);
    const scrubSeekTimerRef = useRef<number>();
    const cancelScrubSeek = useCallback(() => {
        window.clearTimeout(scrubSeekTimerRef.current);
        scrubSeekTimerRef.current = undefined;
    }, []);
    const releaseSeekRef = useRef<{frame: number; handoff: number} | null>(null);
    const releasePreviewRef = useRef<{handoff: number; animation?: number} | null>(null);
    const stopReleasePreview = useCallback(() => {
        const release = releasePreviewRef.current;
        if (!release) return;
        if (release.animation !== undefined) cancelAnimationFrame(release.animation);
        releasePreviewRef.current = null;
        previewFrameRef.current = null;
    }, []);
    const forwardResumeRef = useRef<{time: number; timer: number} | null>(null);
    const cancelForwardResume = useCallback((presentedTime: number | null = null) => {
        if (forwardResumeTimeRef) forwardResumeTimeRef.current = presentedTime;
        const resume = forwardResumeRef.current;
        if (!resume) return;
        window.clearTimeout(resume.timer);
        forwardResumeRef.current = null;
        if (videoRef.current) videoRef.current.playbackRate = 1;
    }, [forwardResumeTimeRef]);
    const appliedPlaybackSeekRef = useRef<IProps['playbackSeek']>();
    const onFrameDrawnRef = useRef(onFrameDrawn);
    onFrameDrawnRef.current = onFrameDrawn;
    const onTimeUpdateRef = useRef(onTimeUpdate);
    onTimeUpdateRef.current = onTimeUpdate;
    const frameForPlaybackRef = useRef(frameForPlayback);
    frameForPlaybackRef.current = frameForPlayback;
    const onPauseRef = useRef(onPause);
    onPauseRef.current = onPause;

    // 同样稳定 onPlayPause，避免播放时键盘 listener 每帧重注册
    const onPlayPauseRef = useRef(onPlayPause);
    onPlayPauseRef.current = onPlayPause;

    // 监听视频源变化，重置所有状态
    useEffect(() => {
        stopReleasePreview();
        releaseSeekRef.current = null;
        cancelForwardResume();
        console.log('[1] 视频源变化，重置所有状态');
        EditorModel.videoFrameCanvas = null;
        
        // 重置状态
        setIsVideoLoaded(false);
        setIsFpsDetecting(false);
        setVideoDuration(0);
        setVideoSize({ width: 0, height: 0 });
        hasEndedRef.current = false;
        firstFrameDrawnRef.current = false;
        previewFrameRef.current = null;
        pausedForPreviewRef.current = false;
        scrubOriginTimeRef.current = null;
        seekTargetRef.current = null;
        
        // 清空 canvas
        const canvas = canvasRef.current;
        if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }
        }
        
        // 取消所有正在进行的回调
        const video = videoRef.current;
        if (video) {
            if (pendingSeekedRef.current) {
                video.removeEventListener('seeked', pendingSeekedRef.current);
                pendingSeekedRef.current = null;
            }
            if (videoFrameCallbackIdRef.current !== undefined) {
                if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
                    video.cancelVideoFrameCallback(videoFrameCallbackIdRef.current);
                }
                videoFrameCallbackIdRef.current = undefined;
            }
        }
        if (requestRef.current) {
            cancelAnimationFrame(requestRef.current);
            requestRef.current = undefined;
        }
    }, [videoSrc, cancelForwardResume, stopReleasePreview]);

    // 从视频元数据快速获取帧率
    const detectFrameRate = useCallback((video: HTMLVideoElement): Promise<number> => {
        return new Promise((resolve) => {
            if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
                setIsFpsDetecting(true);

                // 只需要 2 帧就能从 metadata 推算帧率
                let firstMediaTime: number | null = null;

                const callback = (now: number, metadata: VideoFrameMetadata) => {
                    if (firstMediaTime === null) {
                        firstMediaTime = metadata.mediaTime;
                        video.requestVideoFrameCallback(callback);
                    } else {
                        // 两帧时间差的倒数就是帧率
                        const frameDuration = metadata.mediaTime - firstMediaTime;
                        const measuredFps = frameDuration > 0 ? Math.round(1 / frameDuration) : 30;

                        video.pause();
                        video.currentTime = 0;
                        setIsFpsDetecting(false);
                        resolve(measuredFps);
                    }
                };

                video.currentTime = 0;
                video.play().then(() => {
                    video.requestVideoFrameCallback(callback);
                }).catch((err: unknown) => {
                    if (!isAbortError(err)) {
                        console.error('帧率检测播放失败:', err);
                    }
                    setIsFpsDetecting(false);
                    resolve(30);
                });
            } else {
                resolve(30);
            }
        });
    }, []);

    const getPlaybackRaster = useCallback((): ISize | undefined => {
        const canvas = canvasRef.current;
        if (!canvas || !videoSize.width || !videoSize.height) return undefined;

        // Before the renderer positions the canvas, its default bitmap size is not a layout constraint.
        const dpr = window.devicePixelRatio || 1;
        const display = canvas.style.width ? canvas : (containerRef.current ?? canvas);
        const rect = display.getBoundingClientRect();
        const scale = Math.min(1,
            rect.width > 0 ? rect.width * dpr / videoSize.width : 1,
            rect.height > 0 ? rect.height * dpr / videoSize.height : 1);
        return {
            width: Math.max(1, Math.round(videoSize.width * scale)),
            height: Math.max(1, Math.round(videoSize.height * scale)),
        };
    }, [videoSize]);

    const drawSource = useCallback((source: CanvasImageSource) => {
        const canvas = canvasRef.current;
        const raster = getPlaybackRaster();
        if (!canvas || !raster) return false;
        if (source instanceof HTMLCanvasElement &&
            (source.width !== raster.width || source.height !== raster.height)) return false;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;

        if (canvas.width !== raster.width || canvas.height !== raster.height) {
            canvas.width = raster.width;
            canvas.height = raster.height;
        }
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        return true;
    }, [getPlaybackRaster]);

    // A completed native seek can be far behind a fast reversal of the pointer.
    const drawFrame = useCallback(() => {
        const video = videoRef.current;
        if (!video || !isVideoLoaded || video.readyState < 2 || video.seeking || pendingSeekedRef.current ||
            previewFrameRef.current !== null || forwardResumeRef.current !== null) return false;
        const scrubFrame = scrubFrameRef?.current;
        if (scrubFrame != null && Math.abs(video.currentTime * detectedFps - scrubFrame) > 2) return false;
        if (!drawSource(video)) return false;

        // Publish the decoded pixels and redraw labels in this event, without JPEG encoding/decoding.
        if (video.paused) {
            onFrameDrawnRef.current?.(Math.max(0, Math.min(totalFramesRef.current - 1, Math.round(video.currentTime * detectedFps))));
            renderPausedFrame(video, pausedFrameRef.current);
        }

        // 如果是第一帧绘制完成，触发回调
        if (!firstFrameDrawnRef.current && onFirstFrameDrawnRef.current) {
            firstFrameDrawnRef.current = true;
            // Canvas drawImage is synchronous; copy before another seek can clear it.
            onFirstFrameDrawnRef.current(canvasRef.current);
        }
        return true;
    }, [isVideoLoaded, detectedFps, drawSource, scrubFrameRef]);

    useEffect(() => {
        // Metadata and frame decode can arrive in separate events or in the same React commit.
        drawFrame();
    }, [drawFrame]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !scrubFrameRef || !isVideoLoaded || videoDuration <= 0 || videoDuration > 15) return undefined;
        let currentSize: ISize | undefined;
        let timer: number | undefined;
        const refreshCache = () => {
            const raster = getPlaybackRaster();
            if (!raster || (currentSize?.width === raster.width && currentSize.height === raster.height)) return;
            previewCacheRef.current?.dispose();
            previewCacheRef.current = createVideoScrubPreview(videoSrc, detectedFps, videoDuration, raster);
            currentSize = raster;
        };
        const scheduleCache = () => {
            const raster = getPlaybackRaster();
            if (raster && (canvas.width !== raster.width || canvas.height !== raster.height) &&
                scrubFrameRef.current == null && previewFrameRef.current === null) drawFrame();
            window.clearTimeout(timer);
            timer = window.setTimeout(refreshCache, 120);
        };

        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(scheduleCache);
        observer?.observe(canvas);
        if (containerRef.current) observer?.observe(containerRef.current);
        window.addEventListener('resize', scheduleCache);
        refreshCache();
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', scheduleCache);
            window.clearTimeout(timer);
            previewCacheRef.current?.dispose();
            previewCacheRef.current = undefined;
        };
    }, [videoSrc, videoDuration, detectedFps, isVideoLoaded, scrubFrameRef, getPlaybackRaster, drawFrame]);

    useEffect(() => {
        const video = videoRef.current;
        return () => {
            stopReleasePreview();
            cancelForwardResume();
            if (pendingSeekedRef.current) video?.removeEventListener('seeked', pendingSeekedRef.current);
            if (EditorModel.videoElement === video) {
                EditorModel.videoElement = null;
                EditorModel.videoFrameCanvas = null;
            }
            const frame = pausedFrameRef.current;
            if (frame) { frame.width = 0; frame.height = 0; }
        };
    }, [cancelForwardResume, stopReleasePreview]);

    // 处理视频元数据加载
    const handleLoadedMetadata = useCallback(async () => {
        const video = videoRef.current;
        if (!video) return;

        const duration = video.duration;
        const videoSizeData = {
            width: video.videoWidth,
            height: video.videoHeight
        };

        setVideoDuration(duration);
        setVideoSize(videoSizeData);

        // Preserve backend-probed metadata; estimate only when metadata is unavailable.
        const realFps = fps > 0 ? fps : await detectFrameRate(video);
        setDetectedFps(realFps);
        
        const totalFrames = sourceTotalFrames || Math.round(duration * realFps); // Preserve the probed frame count when available.
        totalFramesRef.current = totalFrames;
        if (!pausedFrameRef.current) pausedFrameRef.current = document.createElement('canvas');
        setIsVideoLoaded(true);
        // 将 video 元素暴露给 EditorModel，供检测等功能全分辨率截帧
        EditorModel.videoElement = video;

        if (onLoadedMetadata) {
            onLoadedMetadata(duration, totalFrames, realFps, videoSizeData);
        }

        focusableElementRef.current?.focus();
    }, [detectFrameRate, onLoadedMetadata, fps, sourceTotalFrames]);

    // Decode one preview at a time. Releasing the playhead gives the final position priority.
    const seekToTime = useCallback((time: number, commit = false) => {
        const video = videoRef.current;
        if (!video) return;
        seekTargetRef.current = time;
        const closeToTarget = Math.abs(video.currentTime - time) < 0.5 / detectedFps;
        if (pendingSeekedRef.current) {
            if (!commit || closeToTarget) return;
            video.removeEventListener('seeked', pendingSeekedRef.current);
            pendingSeekedRef.current = null;
        }
        if (!video.seeking && closeToTarget) {
            seekTargetRef.current = null;
            return;
        }
        let inFlightTime = time;

        const handleSeeked = () => {
            if (video.seeking) return;
            const target = seekTargetRef.current;
            const queued = target !== null && Math.abs(inFlightTime - target) >= 0.5 / detectedFps;
            // Present decoded preview frames even when the pointer has already moved again.
            if (!queued || !video.paused) {
                pendingSeekedRef.current = null;
                if (drawFrame() && !video.paused) {
                    const frame = Math.max(0, Math.min(totalFramesRef.current - 1, Math.round(video.currentTime * detectedFps)));
                    onFrameDrawnRef.current?.(frame);
                }
            }
            if (queued) {
                pendingSeekedRef.current = handleSeeked;
                inFlightTime = target;
                video.currentTime = target;
                return;
            }
            video.removeEventListener('seeked', handleSeeked);
            pendingSeekedRef.current = null;
            seekTargetRef.current = null;
        };
        pendingSeekedRef.current = handleSeeked;
        video.addEventListener('seeked', handleSeeked);
        video.currentTime = time;
    }, [drawFrame, detectedFps]);

    // 使用 requestVideoFrameCallback 实现精确的逐帧更新
    // 优化：先立即请求下一帧，然后再执行耗时操作，避免延迟累积
    // 通过 onTimeUpdateRef 读取回调，使播放循环不随父组件重渲染而重启。
    // 这避免了 play effect 因 onTimeUpdate 变化而每帧重启 rVFC 循环。
    // eslint-disable-next-line complexity -- Present frames in order across native, cached and forward playback.
    const updateVideoFrame = useCallback((_now?: number, metadata?: VideoFrameMetadata) => {
        const video = videoRef.current;
        if (!video) return;

        // 关键优化：先立即请求下一帧，避免延迟累积
        // 如果视频还在播放，继续请求下一帧（必须在执行耗时操作之前）
        if (!video.paused && !video.ended) {
            if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
                videoFrameCallbackIdRef.current = video.requestVideoFrameCallback(updateVideoFrame);
            } else {
                // 降级方案：使用 requestAnimationFrame
                requestRef.current = requestAnimationFrame(updateVideoFrame);
            }
        }
        if (video.seeking || pendingSeekedRef.current) return;

        const videoTime = metadata?.mediaTime ?? video.currentTime;
        const videoFrame = Math.min(totalFramesRef.current - 1, Math.round(videoTime * detectedFps));
        const release = releasePreviewRef.current;
        if (release) {
            if (video.readyState < 2 || videoFrame < release.handoff) return;
            stopReleasePreview();
            cancelForwardResume(videoTime);
        }
        if (previewFrameRef.current !== null) return;

        const resume = forwardResumeRef.current;
        if (resume) {
            if (!metadata || videoTime < resume.time - 0.5 / detectedFps) return;
            if (videoTime > resume.time + 2 / detectedFps) {
                cancelForwardResume();
                seekToTime(resume.time, true);
                return;
            }
            // The decoder can present the target before the media clock catches up.
            cancelForwardResume(videoTime);
        } else if (forwardResumeTimeRef?.current != null) {
            const target = forwardResumeTimeRef.current;
            if (videoTime < target - 0.5 / detectedFps) return;
            if ((metadata || typeof video.requestVideoFrameCallback !== 'function') && video.currentTime >= target) {
                forwardResumeTimeRef.current = null;
            }
        }
        const playable = frameForPlaybackRef.current?.(videoFrame, 1) ?? videoFrame;
        if (playable < 0) {
            hasEndedRef.current = true;
            video.pause();
            onPauseRef.current?.();
            return;
        }
        if (playable !== videoFrame) {
            if (!video.seeking) video.currentTime = playable / detectedFps;
            return;
        }

        if (drawFrame()) onTimeUpdateRef.current?.(videoTime, videoFrame);
    }, [detectedFps, drawFrame, cancelForwardResume, seekToTime, forwardResumeTimeRef, stopReleasePreview]);

    // 处理视频时间更新（仅用于暂停时的同步，播放时使用 requestVideoFrameCallback）
    const handleTimeUpdate = useCallback(() => {
        const video = videoRef.current;
        if (!video || video.ended || video.seeking || pendingSeekedRef.current || !onTimeUpdateRef.current || isPlaying || scrubFrameRef?.current != null) return;

        const videoTime = video.currentTime;
        const videoFrame = Math.max(0, Math.min(totalFramesRef.current - 1, Math.round(videoTime * detectedFps)));

        onTimeUpdateRef.current(videoTime, videoFrame);
        drawFrame();
    }, [detectedFps, drawFrame, isPlaying, scrubFrameRef]);

    // 播放控制 - 只有在视频加载完成且帧率检测完成后才允许播放
    useLayoutEffect(() => {
        const video = videoRef.current;
        if (!video || !isVideoLoaded || isFpsDetecting) return undefined;
        let cancelled = false;

        // eslint-disable-next-line complexity -- Playback and pause share the pending native play promise.
        const playVideo = async (): Promise<void> => {
            if (isPlaying) {
                let playPromise: Promise<void> | null = null;
                try {
                    if (pendingSeekedRef.current) {
                        video.removeEventListener('seeked', pendingSeekedRef.current);
                        pendingSeekedRef.current = null;
                        const target = seekTargetRef.current;
                        seekTargetRef.current = null;
                        if (target !== null) video.currentTime = target;
                    }
                    const ended = video.ended || hasEndedRef.current;
                    hasEndedRef.current = false;
                    if (ended) {
                        const firstFrame = frameForPlaybackRef.current?.(0, 1) ?? 0;
                        video.currentTime = Math.max(0, firstFrame) / detectedFps;
                        // 等待 seek 完成
                        await new Promise<void>((resolve) => {
                            const onSeeked = () => {
                                video.removeEventListener('seeked', onSeeked);
                                resolve();
                            };
                            video.addEventListener('seeked', onSeeked);
                            setTimeout(() => { video.removeEventListener('seeked', onSeeked); resolve(); }, 300);
                        });
                    }
                    if (cancelled) return;
                    
                    // 存储 play() Promise
                    playPromise = video.play();
                    playPromiseRef.current = playPromise;
                    
                    await playPromise;
                    
                    // 确保播放成功后才启动逐帧更新
                    if (!cancelled && playPromiseRef.current === playPromise) {
                        // 注意：不在这里调用 onPlay()，因为播放操作是由父组件控制的
                        // 父组件通过设置 isPlaying prop 来控制播放状态
                        
                        updateVideoFrame();
                    }
                } catch (err: unknown) {
                    // 忽略 AbortError，这是正常的暂停行为
                    if (!isAbortError(err)) {
                        console.error('视频播放失败:', err);
                    }
                } finally {
                    if (playPromiseRef.current === playPromise) playPromiseRef.current = null;
                }
            } else {
                const presentedTime = forwardResumeTimeRef?.current;
                const wasDecodingForward = forwardResumeRef.current !== null || presentedTime != null;
                stopReleasePreview();
                cancelForwardResume();
                // 只有在视频实际播放时才调用 pause()
                if (!video.paused) {
                    video.pause();
                }

                // Capture the paused frame for annotation and inference.
                if (!video.ended && (!wasDecodingForward ||
                    (presentedTime != null && Math.abs(video.currentTime - presentedTime) < 0.5 / detectedFps))) drawFrame();

                // 取消逐帧更新循环
                if (videoFrameCallbackIdRef.current !== undefined) {
                    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
                        video.cancelVideoFrameCallback(videoFrameCallbackIdRef.current);
                    }
                    videoFrameCallbackIdRef.current = undefined;
                }
                if (requestRef.current) {
                    cancelAnimationFrame(requestRef.current);
                    requestRef.current = undefined;
                }
                
                // 注意：不在这里调用 onPause()，因为暂停操作是由父组件控制的
                // 只在视频自然播放完毕时（handleVideoEnded）才调用 onPause()
            }
        };

        playVideo();

        // 清理函数
        return () => {
            cancelled = true;
            if (videoFrameCallbackIdRef.current !== undefined) {
                if ('requestVideoFrameCallback' in HTMLVideoElement.prototype && video) {
                    video.cancelVideoFrameCallback(videoFrameCallbackIdRef.current);
                }
            }
            if (requestRef.current) {
                cancelAnimationFrame(requestRef.current);
            }
        };
    }, [isPlaying, isVideoLoaded, isFpsDetecting, detectedFps, updateVideoFrame, drawFrame, cancelForwardResume, forwardResumeTimeRef, stopReleasePreview]);

    const findScrubPreview = useCallback((frame: number, minimum = 0, maximum = Infinity) => {
        if (!previewCacheRef.current) return undefined;
        const preview = previewCacheRef.current.find(frame, candidate => candidate >= minimum && candidate <= maximum &&
            (frameForPlaybackRef.current?.(candidate, 1) ?? candidate) === candidate);
        if (!preview) return undefined;
        const raster = getPlaybackRaster();
        return raster?.width === preview.canvas.width && raster.height === preview.canvas.height ? preview : undefined;
    }, [getPlaybackRaster]);

    const paintScrubPreview = useCallback((frame: number, minimum = 0, maximum = Infinity) => {
        const preview = findScrubPreview(frame, minimum, maximum);
        if (!preview) return false;
        if (preview.frame === previewFrameRef.current &&
            canvasRef.current?.width === preview.canvas.width && canvasRef.current.height === preview.canvas.height) return true;
        if (!drawSource(preview.canvas)) return false;
        previewFrameRef.current = preview.frame;
        onFrameDrawnRef.current?.(preview.frame, true);
        return true;
    }, [drawSource, findScrubPreview]);

    const resumeNativeVideo = useCallback((video: HTMLVideoElement) => {
        hasEndedRef.current = false;
        const promise = video.play();
        playPromiseRef.current = promise;
        promise.then(() => {
            if (playPromiseRef.current === promise && videoRef.current === video &&
                !video.paused && !pausedForPreviewRef.current) updateVideoFrame();
        }).catch(error => {
            if (playPromiseRef.current === promise && !isAbortError(error) && videoRef.current === video) {
                stopReleasePreview();
                cancelForwardResume();
                onPauseRef.current?.();
            }
        }).finally(() => {
            if (playPromiseRef.current === promise) playPromiseRef.current = null;
        });
    }, [cancelForwardResume, stopReleasePreview, updateVideoFrame]);

    const startReleasePreview = useCallback((frame: number, handoff: number) => {
        const release: {handoff: number; animation?: number} = {handoff};
        releasePreviewRef.current = release;
        const startedAt = performance.now();
        const present = (now: number) => {
            if (releasePreviewRef.current !== release) return;
            const elapsed = Math.max(0, now - startedAt);
            const next = Math.min(handoff, frame + Math.floor(elapsed * detectedFps / 1000) + 1);
            paintScrubPreview(next, Math.max(frame, previewFrameRef.current ?? frame), handoff);
            if (forwardResumeTimeRef) forwardResumeTimeRef.current = Math.max(frame, previewFrameRef.current ?? frame) / detectedFps;
            if (next < handoff) release.animation = requestAnimationFrame(present);
        };
        if (forwardResumeTimeRef) forwardResumeTimeRef.current = frame / detectedFps;
        release.animation = requestAnimationFrame(present);
    }, [detectedFps, forwardResumeTimeRef, paintScrubPreview]);

    useLayoutEffect(() => {
        if (!onScrubFrameRef) return undefined;
        // eslint-disable-next-line complexity -- Drag updates and release share the current decoder and cache.
        onScrubFrameRef.current = (frame, commit) => {
            const video = videoRef.current;
            if (!video || !isVideoLoaded) return;
            cancelScrubSeek();
            const time = frame / detectedFps;
            if (commit) {
                // Begin a far seek on release before the editor updates its controls.
                const origin = scrubOriginTimeRef.current ?? video.currentTime;
                scrubOriginTimeRef.current = null;
                const distance = time - video.currentTime;
                const needsSeek = Math.abs(distance) > 0.6 ||
                    (Math.abs(origin - time) > 0.6 && Math.abs(distance) >= 0.5 / detectedFps &&
                        (video.seeking || pendingSeekedRef.current || distance < 0));
                if (isPlaying && pausedForPreviewRef.current && needsSeek) {
                    // Prepare the nearby frame the cached playback will reach next.
                    const preview = video.muted && time + 0.3 < video.duration ? findScrubPreview(frame) : undefined;
                    const handoff = preview
                        ? findScrubPreview(frame + 3, Math.max(frame, preview.frame) + 1, frame + 5)?.frame
                        : undefined;
                    if (handoff !== undefined) releaseSeekRef.current = {frame, handoff};
                    seekToTime((handoff ?? frame) / detectedFps, true);
                }
                return;
            }
            releaseSeekRef.current = null;
            if (releasePreviewRef.current) {
                scrubOriginTimeRef.current = forwardResumeTimeRef?.current ?? video.currentTime;
                pausedForPreviewRef.current = isPlaying;
            }
            stopReleasePreview();
            cancelForwardResume();
            if (!paintScrubPreview(frame)) {
                previewFrameRef.current = null;
                seekToTime(frame / detectedFps);
                if (!video.seeking && !pendingSeekedRef.current) drawFrame();
                return;
            }
            // Keep an in-flight seek reusable, but discard targets superseded by the pointer.
            seekTargetRef.current = null;
            if (!video.paused) {
                scrubOriginTimeRef.current = video.currentTime;
                playPromiseRef.current = null;
                video.pause();
                pausedForPreviewRef.current = true;
                if (videoFrameCallbackIdRef.current !== undefined) video.cancelVideoFrameCallback(videoFrameCallbackIdRef.current);
                if (requestRef.current !== undefined) cancelAnimationFrame(requestRef.current);
            }
            if (isPlaying && pausedForPreviewRef.current && Math.abs(video.currentTime - time) > 0.6) {
                // Start one native seek once the pointer settles. Cached previews still own the canvas.
                const pointerFrame = scrubFrameRef?.current;
                const source = video.src;
                scrubSeekTimerRef.current = window.setTimeout(() => {
                    if (pointerFrame != null && scrubFrameRef?.current === pointerFrame &&
                        video.src === source && !video.seeking && !pendingSeekedRef.current) seekToTime(time);
                }, 20);
            }
        };
        return () => {
            cancelScrubSeek();
            onScrubFrameRef.current = null;
        };
    }, [onScrubFrameRef, isVideoLoaded, paintScrubPreview, seekToTime, detectedFps, drawFrame, cancelForwardResume, cancelScrubSeek, scrubFrameRef, isPlaying, stopReleasePreview, findScrubPreview, forwardResumeTimeRef]);

    // Paused position follows Redux; during playback only an explicit seek moves the decoder.
    // eslint-disable-next-line complexity -- The seek effect hands off between native and cached playback.
    useLayoutEffect(() => {
        const video = videoRef.current;
        if (!video || !isVideoLoaded) return;

        if (playbackSeek && playbackSeek !== appliedPlaybackSeekRef.current) {
            appliedPlaybackSeekRef.current = playbackSeek;
            cancelScrubSeek();
            if (releasePreviewRef.current) pausedForPreviewRef.current = isPlaying;
            stopReleasePreview();
            cancelForwardResume();
            const {frame, commit} = playbackSeek;
            const handoff = releaseSeekRef.current?.frame === frame ? releaseSeekRef.current.handoff : undefined;
            releaseSeekRef.current = null;
            const releaseFrameReady = commit && (previewFrameRef.current !== null || pausedForPreviewRef.current) && paintScrubPreview(frame);

            // Continue decoding short forward moves from the current GOP; a fresh
            // seek can force the 4K decoder to start at a much earlier keyframe.
            const time = frame / detectedFps;
            const distance = time - video.currentTime;
            const canDecodeForward = commit && pausedForPreviewRef.current && isPlaying && video.muted &&
                video.videoWidth * video.videoHeight > 1920 * 1080 && video.readyState >= 2 &&
                !video.seeking && !pendingSeekedRef.current && typeof video.requestVideoFrameCallback === 'function' &&
                distance > 1 / detectedFps && distance <= 0.6 && time + 0.15 < video.duration;
            // Cached frames can play briefly while a distant seek is still decoding.
            const bridging = releaseFrameReady && handoff !== undefined && isPlaying;
            if (bridging) startReleasePreview(frame, handoff);
            else previewFrameRef.current = null;
            if (canDecodeForward && !bridging) {
                if (forwardResumeTimeRef) forwardResumeTimeRef.current = time;
                const timer = window.setTimeout(() => {
                    cancelForwardResume();
                    seekToTime(time, true);
                }, 175);
                forwardResumeRef.current = {time, timer};
                video.playbackRate = 6;
            } else {
                if (commit && isPlaying && !bridging && forwardResumeTimeRef) forwardResumeTimeRef.current = time;
                seekToTime(bridging ? handoff / detectedFps : time, commit);
                if (!video.seeking && !pendingSeekedRef.current) drawFrame();
            }
            if (pausedForPreviewRef.current && (commit || scrubFrameRef?.current == null)) {
                pausedForPreviewRef.current = false;
                if (isPlaying) resumeNativeVideo(video);
            }
            return;
        }
        if (isPlaying || scrubFrameRef?.current != null) return;

        // At natural EOF, keep the frame the browser already presented.
        const atEndedFrame = video.ended && currentFrame === totalFramesRef.current - 1;
        if (!atEndedFrame &&
            (pendingSeekedRef.current || Math.abs(video.currentTime - currentTime) >= 0.5 / detectedFps)) {
            const lastFrame = totalFramesRef.current - 1;
            if (currentFrame !== (frameForPlaybackRef.current?.(lastFrame, -1) ?? lastFrame)) {
                hasEndedRef.current = false;
            }
            seekToTime(currentTime);
        }
    }, [currentFrame, currentTime, isVideoLoaded, isPlaying, playbackSeek, seekToTime, detectedFps, scrubFrameRef, paintScrubPreview, drawFrame, resumeNativeVideo, cancelForwardResume, forwardResumeTimeRef, cancelScrubSeek, startReleasePreview, stopReleasePreview]);
    const handleVideoEnded = useCallback(() => {
        // 防止重复触发
        if (hasEndedRef.current) {
            return;
        }
        hasEndedRef.current = true;
        stopReleasePreview();
        cancelForwardResume();

        const video = videoRef.current;

        // 立即取消所有帧回调，避免残留回调干扰状态
        if (video && videoFrameCallbackIdRef.current !== undefined) {
            if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
                video.cancelVideoFrameCallback(videoFrameCallbackIdRef.current);
            }
            videoFrameCallbackIdRef.current = undefined;
        }
        if (requestRef.current) {
            cancelAnimationFrame(requestRef.current);
            requestRef.current = undefined;
        }

        // 通知父组件最终帧位置（用整数帧号，不从 duration 浮点重算）
        if (video) {
            const finalFrame = Math.max(0, totalFramesRef.current - 1);
            onTimeUpdateRef.current?.(video.currentTime, finalFrame);
            drawFrame();
        }

        // 通知父组件停止播放
        if (onPause) {
            onPause();
        }
    }, [onPause, drawFrame, cancelForwardResume, stopReleasePreview]);

    // 键盘快捷键 - 空格键播放/暂停
    // 键盘快捷键 — 通过 ref 读取 onPlayPause，listener 只注册一次（不会因 prop 变化而重注册）
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const video = videoRef.current;
            if (!video || !isVideoLoaded) return;

            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
                return;
            }

            switch (e.key) {
                case ' ':
                    e.preventDefault();
                    e.stopPropagation();
                    onPlayPauseRef.current?.();
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isVideoLoaded]);

    // 设置播放速率为1.0（正常速度）
    useEffect(() => {
        const video = videoRef.current;
        if (video) {
            video.playbackRate = 1.0;
        }
    }, []);

    // 控制视频静音状态
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const resumeTime = forwardResumeRef.current?.time;
        if (!defaultMuted && resumeTime !== undefined) {
            cancelForwardResume();
            seekToTime(resumeTime, true);
        }
        video.muted = defaultMuted;
    }, [defaultMuted, cancelForwardResume, seekToTime]);

    return (
        <div 
            className="VideoPlayer" 
            ref={containerRef} 
            style={size}
        >
            {/* 用于接收焦点的透明覆盖层 */}
            <div
                ref={focusableElementRef}
                tabIndex={0}
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    outline: 'none', // 移除焦点时的轮廓
                    zIndex: 1
                }}
                aria-label={texts.video.playerAriaLabel}
            />
            <video
                ref={videoRef}
                src={videoSrc}
                onLoadedMetadata={handleLoadedMetadata}
                onLoadedData={drawFrame}
                onTimeUpdate={handleTimeUpdate}
                onEnded={handleVideoEnded}
                preload="auto"
                muted={defaultMuted}
            />
            <canvas
                ref={canvasRef}
                className="VideoCanvas"
            />
            {(!isVideoLoaded || isFpsDetecting) && (
                <div className="LoadingOverlay">
                    <div className="LoadingSpinner"></div>
                    <p>{isFpsDetecting ? '正在解析处理视频...' : '加载视频中...'}</p>
                    {processingProgress > 0 && (
                        <div className="ProgressBar">
                            <div className="ProgressBarFill" style={{ width: `${processingProgress}%` }}></div>
                            <span className="ProgressText">{processingProgress}%</span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default VideoPlayer;
