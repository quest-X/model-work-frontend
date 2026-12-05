import {createVideoFramePlaceholders, findPlayableFrame, getPlaybackFrame} from './VideoFrameState';
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { connect } from 'react-redux';
import './VideoEditor.scss';
import VideoPlayer from '../VideoPlayer/VideoPlayer';
import FramePlayer from '../FramePlayer/FramePlayer';
import VideoTimeline from '../VideoTimeline/VideoTimeline';
import Editor from '../Editor/Editor';
import { AppState } from '../../../store';
import { VideoData } from '../../../store/video/types';
import { DepthEstimate, ImageData } from '../../../store/labels/types';
import { ISize } from '../../../interfaces/ISize';
import {
    updateVideoCurrentFrame as updateVideoCurrentFrameAction,
    updateVideoPlayingStatus as updateVideoPlayingStatusAction,
    updateVideoMetadata as updateVideoMetadataAction
} from '../../../store/video/actionCreators';
import { updateImageDataById as updateImageDataByIdAction, updateImageData as updateImageDataAction, updateActiveImageIndex as updateActiveImageIndexAction, addImageData as addImageDataAction, toggleImageSelection as toggleImageSelectionAction } from '../../../store/labels/actionCreators';
import { ImageRepository } from '../../../logic/imageRepository/ImageRepository';
import { EditorActions } from '../../../logic/actions/EditorActions';
import { ViewPortActions } from '../../../logic/actions/ViewPortActions';
import { EditorModel } from '../../../staticModels/EditorModel';
import { Language } from '../../../data/LanguageConfig';
import {getVideoThumbnailSize} from '../../../utils/VideoThumbnailUtil';
import {store} from '../../../index';

// Module-level stable empty array used as fallback for `frames` prop when
// fast_ffmpeg_mode runs in on-demand mode (sessionId only, preExtractedFrames undefined).
// CRITICAL: must be a stable reference — inline `[]` creates a new reference per render,
// causing FramePlayer's useCallback chain (loadFrameImage → drawFrame → play effect)
// to churn and re-run the play effect per frame, triggering end-of-play frame 0 reset bug.
const EMPTY_FRAMES: File[] = [];

type RenderDepthFrame = (depth: DepthEstimate | undefined, frame: number) => React.ReactNode;
export type ComparisonPane = 'original' | 'result';

// Keep per-frame updates in the preview so playback controls retain their throttled redraws.
const VideoDepthFrames = React.forwardRef<(frame: number) => void, {
    initialFrame: number;
    images: ImageData[];
    renderFrame: RenderDepthFrame;
}>(({initialFrame, images, renderFrame}, ref) => {
    const [frame, setFrame] = useState(initialFrame);
    React.useImperativeHandle(ref, () => setFrame, []);
    return <>{renderFrame(images[frame]?.depthEstimate, frame)}</>;
});

interface IProps {
    activeVideo: VideoData | null;
    imagesData: ImageData[];
    activeImageIndex: number;
    language: Language;
    editorSize: ISize;
    resultPane?: React.ReactNode;
    renderDepthFrame?: RenderDepthFrame;
    activeComparisonPane?: ComparisonPane;
    onComparisonInteraction?: React.ReactEventHandler<HTMLDivElement>;
    updateVideoCurrentFrame: (videoId: string, frameNumber: number, timestamp: number) => void;
    updateVideoPlayingStatus: (videoId: string, isPlaying: boolean) => void;
    updateVideoMetadata: (videoId: string, duration: number, fps: number, totalFrames: number, videoSize: ISize) => void;
    updateImageDataById: (id: string, newImageData: ImageData) => void;
    updateImageData: (imageData: ImageData[]) => void;
    updateActiveImageIndex: (index: number) => void;
    addImageData: (imageData: ImageData[]) => void;
    toggleImageSelection: (imageId: string) => void;
}

export const VideoEditor: React.FC<IProps> = ({
    activeVideo,
    imagesData,
    activeImageIndex,
    language,
    editorSize,
    resultPane,
    renderDepthFrame,
    activeComparisonPane,
    onComparisonInteraction,
    updateVideoCurrentFrame,
    updateVideoPlayingStatus,
    updateVideoMetadata,
    updateImageDataById,
    updateImageData,
    updateActiveImageIndex,
    addImageData
}) => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [playbackSeek, setPlaybackSeek] = useState<{videoId: string; frame: number; commit: boolean}>();
    const scrubFrameRef = React.useRef<number | null>(null);
    const nativeScrubRef = React.useRef<((frame: number, commit?: boolean) => void) | null>(null);
    const forwardResumeTimeRef = React.useRef<number | null>(null);
    const [videoUrl, setVideoUrl] = useState<string>('');
    useEffect(() => {
        setIsPlaying(activeVideo?.isPlaying || false);
    }, [activeVideo?.id, activeVideo?.isPlaying]);
    const [, setLoadedThumbnailCount] = useState(0);
    const [, setTotalFrameCount] = useState(0);
    const [isMuted, setIsMuted] = useState<boolean>(true);
    const generationIdRef = React.useRef(0);

    // 使用 ref 存储最新的 imagesData，避免在 useCallback 依赖中包含它
    // 重要：必须在渲染期间同步更新（不能用 useEffect），
    // 否则 batchApplyResults dispatch 后第一次播放回调读到的是旧数组
    const imagesDataRef = React.useRef<ImageData[]>(imagesData);
    imagesDataRef.current = imagesData;
    const hasVisibleFrames = useMemo(() => imagesData.some(image => !image.isDeletedFrame), [imagesData]);
    const frameForPlayback = useCallback((frame: number, direction: 1 | -1) => {
        const images = imagesDataRef.current;
        return images.length ? findPlayableFrame(images, frame, direction) : frame;
    }, []);

    // Ref 模式：存储播放回调中频繁变化的值，使 handleVideoTimeUpdate 的身份稳定。
    // activeVideo 每帧通过 Redux 创建新对象，如果放在 useCallback deps 中会导致
    // handleVideoTimeUpdate 每帧重建 ~30次/秒。用 ref 读取则无此问题。
    const activeVideoRef = React.useRef(activeVideo);
    activeVideoRef.current = activeVideo;
    const activeImageIndexRef = React.useRef(activeImageIndex);
    activeImageIndexRef.current = activeImageIndex;
    const isPlayingRef = React.useRef(isPlaying);
    isPlayingRef.current = isPlaying;

    // Preview uses the original video; backend sessions remain available for inference.
    useEffect(() => {
        if (activeVideo?.fileData?.size > 0) {
            // 递增 generation ID，取消旧视频的缩略图回调
            generationIdRef.current++;
            const url = URL.createObjectURL(activeVideo.fileData);
            setVideoUrl(url);
            return () => {
                const currentImagesData = imagesDataRef.current;
                // QueueActions already saved the old file before activating the next one.
                if (ImageRepository.getActiveFileId() === activeVideo.id && currentImagesData.length > 0) {
                    const firstImg = currentImagesData[0];
                    if (firstImg && ImageRepository.getById(firstImg.id)) {
                        ImageRepository.saveFileCache(activeVideo.id, currentImagesData);
                    }
                }

                URL.revokeObjectURL(url);
                EditorModel.videoFrameImage = null;
                EditorModel.playbackImageData = null;
                generationIdRef.current++;
            };
        }
        // fast_ffmpeg_mode (pre-extracted frames present): cleanup effect
        if (activeVideo?.preExtractedFrames) {
            generationIdRef.current++;
            return () => {
                const currentImagesData = imagesDataRef.current;
                if (ImageRepository.getActiveFileId() === activeVideo.id && currentImagesData.length > 0) {
                    const firstImg = currentImagesData[0];
                    if (firstImg && ImageRepository.getById(firstImg.id)) {
                        ImageRepository.saveFileCache(activeVideo.id, currentImagesData);
                    }
                }
                EditorModel.videoFrameImage = null;
                EditorModel.playbackImageData = null;
                generationIdRef.current++;
            };
        }
        return undefined;
    }, [activeVideo?.fileData, activeVideo?.id, activeVideo?.preExtractedFrames]);
    
    // 确保视频加载后第一帧被选中（如果 activeImageIndex 为 null 或无效）
    useEffect(() => {
        if (activeVideo && hasVisibleFrames) {
            // 如果 activeImageIndex 为 null 或无效，设置为 0（第一帧）
            if (activeImageIndex === null || !imagesData[activeImageIndex] || imagesData[activeImageIndex].isDeletedFrame) {
                const index = Math.max(0, activeImageIndex ?? 0);
                const next = frameForPlayback(index, 1);
                const frame = next >= 0 ? next : frameForPlayback(imagesData.length - 1, -1);
                updateActiveImageIndex(frame);
                updateVideoCurrentFrame(activeVideo.id, frame, frame / activeVideo.fps);
            }
        }
    }, [activeVideo, imagesData, hasVisibleFrames, frameForPlayback, activeImageIndex, updateActiveImageIndex, updateVideoCurrentFrame]);

    // 确保当前帧的图像和标注数据始终同步
    // 关键：playbackImageData 必须始终指向 currentFrame 对应的 imageData，
    // 这样渲染引擎无论在播放还是暂停 seek 时都能读到正确帧的标签
    const lastFrameForImageRef = React.useRef<number>(-1);
    const lastIsPlayingRef = React.useRef<boolean>(false);
    useEffect(() => {
        // The decoded-frame callback owns playback rendering; Redux only refreshes controls.
        if (isPlaying) return;
        if (EditorModel.videoElement?.seeking || scrubFrameRef.current != null) return;
        if (activeVideo && imagesData.length > 0) {
            // 始终同步 playbackImageData 到当前帧
            const decodedFrame = activeVideo.fileData?.size && EditorModel.videoElement
                ? Math.round(EditorModel.videoElement.currentTime * activeVideo.fps)
                : activeVideo.currentFrame;
            const frameData = imagesData[decodedFrame];
            EditorModel.playbackImageData = frameData?.isDeletedFrame ? null : frameData || null;

            const frameChanged = activeVideo.currentFrame !== lastFrameForImageRef.current;
            const playStateChanged = isPlaying !== lastIsPlayingRef.current;
            // 暂停 → 播放 或 播放 → 暂停 时重绘以刷新 Editor canvas 底图
            const needsRedraw = frameChanged || playStateChanged;

            if (needsRedraw) {
                lastFrameForImageRef.current = activeVideo.currentFrame;
                lastIsPlayingRef.current = isPlaying;

                // 视频模式：始终使用缓存的 videoFrameImage，避免用 150x150 缩略图
                const fullResolutionFrameReady = Boolean(EditorModel.videoFrameImage);
                if (fullResolutionFrameReady) {
                    EditorActions.setActiveImage(EditorModel.videoFrameImage);
                }

                // Repository only contains sidebar thumbnails. Wait for
                // FramePlayer's full-resolution frame before rendering labels,
                // otherwise their coordinates are projected against ~200px.
                if (fullResolutionFrameReady && EditorModel.canvas) {
                    EditorActions.fullRender();
                }
            }
        }
    }, [activeVideo?.currentFrame, imagesData, isPlaying]);

    // 监听 activeImageIndex 变化，实现点击缩略图跳转到对应帧
    // 注意：只有在非播放状态下才执行跳转，避免播放时不断暂停
    useEffect(() => {
        if (!activeVideo || imagesData.length === 0) return;
        
        // 如果正在播放，说明是播放时的正常帧更新，不应该触发跳转
        // 只有在暂停状态下，activeImageIndex 的变化才可能是用户点击缩略图
        if (isPlaying) {
            return;
        }
        
        // 当用户点击缩略图时，activeImageIndex 会变化
        // 如果 activeImageIndex 与当前帧不一致，说明用户点击了其他帧的缩略图
        if (activeImageIndex !== null && activeImageIndex !== activeVideo.currentFrame) {
            // 计算目标帧对应的时间戳
            const targetTime = activeImageIndex / activeVideo.fps;
            
            // 更新视频当前帧和时间（这会触发视频播放器跳转）
            updateVideoCurrentFrame(activeVideo.id, activeImageIndex, targetTime);
        }
    }, [activeImageIndex, activeVideo, imagesData.length, isPlaying, updateVideoCurrentFrame]);

    // 缩略图缓冲区：ImageData 未就绪时暂存，就绪后刷入
    const pendingThumbnailsRef = React.useRef<Map<number, HTMLImageElement>>(new Map());

    // fast_ffmpeg_mode: FramePlayer frame-ready callback — stores thumbnail + updates ImageData
    const applyThumbnail = useCallback((frameIdx: number, thumbnailImage: HTMLImageElement): boolean => {
        const currentImagesData = imagesDataRef.current;
        if (frameIdx >= currentImagesData.length) return false;
        const imageData = currentImagesData[frameIdx];
        if (!imageData || imageData.loadStatus) return true; // 已加载，视为成功
        ImageRepository.storeImage(imageData.id, thumbnailImage);
        const updated = { ...imageData, loadStatus: true };
        currentImagesData[frameIdx] = updated;
        updateImageDataById(imageData.id, updated);
        setLoadedThumbnailCount(prev => Math.max(prev, frameIdx + 1));
        return true;
    }, [updateImageDataById]);

    const handleFrameReady = useCallback((frameIdx: number, thumbnailImage: HTMLImageElement) => {
        if (!applyThumbnail(frameIdx, thumbnailImage)) {
            // ImageData 还没创建，缓冲起来
            pendingThumbnailsRef.current.set(frameIdx, thumbnailImage);
        }
    }, [applyThumbnail]);

    // ImageData 就绪后，刷入缓冲区
    useEffect(() => {
        const pending = pendingThumbnailsRef.current;
        if (imagesData.length === 0 || pending.size === 0) return;
        for (const [frameIdx, thumb] of pending) {
            applyThumbnail(frameIdx, thumb);
        }
        console.log(`[VideoEditor] 刷入 ${pending.size} 个缓冲缩略图`);
        pending.clear();
    }, [imagesData.length, applyThumbnail]);


    // 处理第一帧绘制完成 - 生成缩略图 + 全分辨率图像
    const handleFirstFrameDrawn = useCallback(
        (canvas: HTMLCanvasElement) => {
            const currentImagesData = imagesDataRef.current;
            if (!activeVideo || currentImagesData.length === 0) return;

            const firstFrameImageData = currentImagesData[activeVideo.currentFrame] || currentImagesData[0];
            if (!firstFrameImageData) return;
            const generation = generationIdRef.current;
            const isCurrent = () => generation === generationIdRef.current && activeVideoRef.current?.id === activeVideo.id;
            const markFirstFrameLoaded = () => {
                if (!isCurrent()) return;
                // The thumbnail callback can finish after inference; merge into the current frame.
                const latest = store.getState().labels.imagesData.find(image => image.id === firstFrameImageData.id);
                if (latest && !latest.loadStatus) {
                    updateImageDataById(latest.id, {...latest, loadStatus: true});
                }
            };

            // 生成全分辨率图像给 Editor 渲染引擎使用（坐标系必须匹配视频分辨率）
            // 同时缓存到 EditorModel.videoFrameImage，播放时复用避免重复创建
            const setFullResImage = () => {
                // 如果已有缓存且尺寸匹配，直接复用
                const targetW = activeVideo.videoSize.width || canvas.width;
                const targetH = activeVideo.videoSize.height || canvas.height;
                if (EditorModel.videoFrameImage &&
                    (EditorModel.videoFrameImage.naturalWidth || EditorModel.videoFrameImage.width) === targetW &&
                    (EditorModel.videoFrameImage.naturalHeight || EditorModel.videoFrameImage.height) === targetH) {
                    EditorActions.setActiveImage(EditorModel.videoFrameImage);
                    return;
                }
                const fullCanvas = document.createElement('canvas');
                fullCanvas.width = targetW;
                fullCanvas.height = targetH;
                const fullCtx = fullCanvas.getContext('2d');
                fullCtx.drawImage(canvas, 0, 0, fullCanvas.width, fullCanvas.height);
                // Async toBlob avoids blocking main thread (sync toDataURL cost ~50ms+)
                fullCanvas.toBlob((blob) => {
                    if (!blob || !isCurrent()) return;
                    const url = URL.createObjectURL(blob);
                    const fullImage = new Image();
                    fullImage.onload = () => {
                        URL.revokeObjectURL(url);
                        if (!isCurrent()) return;
                        EditorModel.videoFrameImage = fullImage;
                        EditorActions.setActiveImage(fullImage);
                    };
                    fullImage.onerror = () => URL.revokeObjectURL(url);
                    fullImage.src = url;
                }, 'image/jpeg', 0.9);
            };

            // Native playback already published its full-resolution canvas; do not wait for a thumbnail.
            setFullResImage();
            if (firstFrameImageData.loadStatus) return;

            // 生成等比例缩略图给 ImagePreview，避免首帧被塞进方形黑底。
            const sourceWidth = activeVideo.videoSize.width || canvas.width;
            const sourceHeight = activeVideo.videoSize.height || canvas.height;
            const thumbnailSize = getVideoThumbnailSize(sourceWidth, sourceHeight);
            const thumbnailCanvas = document.createElement('canvas');
            thumbnailCanvas.width = thumbnailSize.width;
            thumbnailCanvas.height = thumbnailSize.height;
            const thumbnailCtx = thumbnailCanvas.getContext('2d');

            if (thumbnailCtx && sourceWidth > 0 && sourceHeight > 0) {
                thumbnailCtx.drawImage(canvas, 0, 0, thumbnailSize.width, thumbnailSize.height);

                // Async toBlob to avoid blocking main thread
                thumbnailCanvas.toBlob((blob) => {
                    if (!isCurrent()) return;
                    if (!blob) {
                        markFirstFrameLoaded();
                        return;
                    }
                    const thumbUrl = URL.createObjectURL(blob);
                    const thumbnailImage = new Image();
                    // 不撤销 thumbUrl：ImagePreview <img src={image.src}> 渲染仍指向它
                    thumbnailImage.onload = () => {
                        if (!isCurrent()) {
                            URL.revokeObjectURL(thumbUrl);
                            return;
                        }
                        // 缩略图存入 ImageRepository（给 ImagePreview 用）
                        ImageRepository.storeImage(firstFrameImageData.id, thumbnailImage);
                        markFirstFrameLoaded();
                    };
                    thumbnailImage.onerror = () => {
                        URL.revokeObjectURL(thumbUrl);
                        markFirstFrameLoaded();
                    };
                    thumbnailImage.src = thumbUrl;
                }, 'image/jpeg', 0.5);
            } else {
                markFirstFrameLoaded();
            }
        },
        [activeVideo, updateImageDataById]
    );

    // 处理视频元数据加载
    // 注意：通过 imagesDataRef 访问 imagesData，避免将 imagesData 放入依赖数组导致无限循环
    const metadataLoadedLockRef = React.useRef(false);
    const handleVideoMetadataLoaded = useCallback(
        async (duration: number, frames: number, fps: number, videoSize: ISize) => {
            if (!activeVideo) return;

            // 防止重入：此函数会修改 Redux state，可能间接导致重新触发
            if (metadataLoadedLockRef.current) return;
            metadataLoadedLockRef.current = true;

            try {
                updateVideoMetadata(activeVideo.id, duration, fps, frames, videoSize);

                // 视频模式：缩略图全部常驻。
                //   - 150×150 解码 RGBA ≈ 90KB；8000 帧 ≈ 720MB，Chrome renderer 4GB 还有大量余量
                //   - v2.4.4 砍到 1000 是为堵 tracking OOM，但同期已经在 backend 用 cv2.approxPolyDP
                //     把 SAM 2 polygon 顶点数砍掉 10-20×，那才是真正的内存元凶。LRU 那一刀属于误伤
                //   - 用户体感反馈：低 cap 导致缩略图频繁失效（ImagePreview re-load 不稳）。常驻全部
                //     是最简单的体验
                //   - 30000 帧封顶（≈ 16min @ 30fps）作为变态视频的兜底，避免内存真的失控
                ImageRepository.setLiveImageCap(Math.min(frames + 100, 30000));

                const currentImagesData = imagesDataRef.current;
                // ProjectRestoreService restores both the timeline and the last
                // edited frame. Metadata callbacks must not silently jump it back
                // to frame 0 after the recovery commit.
                const restoredFrame = Math.max(0, Math.min(activeVideo.currentFrame, frames - 1));
                const restoredTime = restoredFrame / fps;

                // ========== 检查是否已经有缓存的 imagesData ==========
                const cachedFileId = ImageRepository.getActiveFileId();
                if (currentImagesData.length > 0 && currentImagesData.length === frames && cachedFileId === activeVideo.id) {
                    const loadedCount = currentImagesData.filter(img => img.loadStatus).length;
                    const loadedPercentage = (loadedCount / frames) * 100;

                    console.log(`[VideoEditor] 7. 检测到 ImageData 缓存，共 ${currentImagesData.length} 帧，已加载 ${loadedCount} 帧 (${loadedPercentage.toFixed(1)}%)`);

                    if (loadedCount > frames * 0.5) {
                        console.log(`[VideoEditor] 8. 缓存有效（${loadedPercentage.toFixed(1)}% 已加载），跳过重新生成`);
                        updateActiveImageIndex(restoredFrame);
                        updateVideoCurrentFrame(activeVideo.id, restoredFrame, restoredTime);
                        setLoadedThumbnailCount(loadedCount);
                        setTotalFrameCount(frames);
                        return;
                    } else {
                        console.log(`[VideoEditor] 9. 缓存无效（仅 ${loadedPercentage.toFixed(1)}% 已加载），将重新生成所有缩略图`);
                    }
                }

                // ========== 如果没有缓存或缓存无效，执行生成逻辑 ==========
                const needsRegeneration = currentImagesData.length === 0 ||
                                          (currentImagesData.length === frames && currentImagesData.filter(img => img.loadStatus).length <= frames * 0.5);

                if (needsRegeneration) {
                    const hasExistingData = currentImagesData.length === frames;
                    console.log(`[VideoEditor] ${hasExistingData ? '缓存无效' : '首次加载'}，共 ${frames} 帧`);
                    setTotalFrameCount(frames);

                    let frameImageDataArray: ImageData[] = [];

                    if (hasExistingData) {
                        // 一次性 bulk dispatch；之前是 N 次 updateImageDataById 循环，
                        // 长视频（数千帧）会让主线程同步卡死，触发浏览器"页面无响应"对话框。
                        frameImageDataArray = currentImagesData.map(img => ({
                            ...img,
                            loadStatus: false
                        }));
                        updateImageData(frameImageDataArray);
                    } else {
                        frameImageDataArray = createVideoFramePlaceholders(frames);
                        addImageData(frameImageDataArray);
                    }

                    console.log(`[VideoEditor] ImageData 准备完成: ${frameImageDataArray.length} 帧`);

                    if (frameImageDataArray.length > 0) {
                        setTimeout(() => {
                            updateVideoCurrentFrame(activeVideo.id, restoredFrame, restoredTime);
                            updateActiveImageIndex(restoredFrame);
                        }, 0);
                    }

                    // Thumbnails are generated by FramePlayer.onFrameReady in fast_ffmpeg_mode; no standalone generation needed here
                }
            } finally {
                metadataLoadedLockRef.current = false;
            }
        },
        [activeVideo, updateVideoMetadata, addImageData, updateVideoCurrentFrame, updateActiveImageIndex, updateImageDataById]
    );

    // 跳转到指定帧的统一入口：time 从 frame 推导，避免双 dispatch 互相踩踏
    // Playback reports frame positions to Redux too. Only user seeks command the players.
    const handleFrameChange = useCallback(
        // eslint-disable-next-line complexity -- Commit and preview use the same seek path.
        (frameNumber: number, commit = false) => {
            const activeVideo = store.getState().video?.activeVideo ?? activeVideoRef.current;
            if (!activeVideo) return;
            const direction = frameNumber < activeVideo.currentFrame ? -1 : 1;
            const target = frameForPlayback(frameNumber, direction);
            const frame = target >= 0 ? target : frameForPlayback(frameNumber, direction === 1 ? -1 : 1);
            if (frame < 0) return;
            frameNumber = frame;
            const nativeVideo = Boolean(activeVideo.fileData?.size);
            if (nativeVideo && scrubFrameRef.current !== null && nativeScrubRef.current) {
                nativeScrubRef.current(frameNumber);
                return;
            }
            if (nativeVideo && commit) nativeScrubRef.current?.(frameNumber, true);
            if (activeVideo.isPlaying || (nativeVideo && commit)) {
                setPlaybackSeek({videoId: activeVideo.id, frame: frameNumber, commit});
                lastFrameRef.current = -1;
            }
            // 同帧跳过，不触发 Redux 更新和 effect 级联
            if (frameNumber === activeVideo.currentFrame) return;
            const timestamp = frameNumber / activeVideo.fps;
            // 同步设置 playbackImageData，确保标签与帧一致（fallback 到 latestImagesData 以抗 AI 批量推理时的 ref 滞后）
            if (!activeVideo.fileData?.size) {
                EditorModel.playbackImageData = getPlaybackFrame(imagesDataRef.current, EditorModel.latestImagesData, frameNumber);
            }
            updateVideoCurrentFrame(activeVideo.id, frameNumber, timestamp);
            updateActiveImageIndex(frameNumber);
        },
        [frameForPlayback, updateVideoCurrentFrame, updateActiveImageIndex]
    );

    const displayedFrame = React.useRef<{videoId: string; frame: number} | null>(null);
    const handleFrameStep = useCallback((offset: number) => {
        const video = store.getState().video?.activeVideo ?? activeVideoRef.current;
        if (!video || video.totalFrames < 1) return;
        const shown = displayedFrame.current;
        const currentFrame = video.isPlaying && shown?.videoId === video.id ? shown.frame : video.currentFrame;
        if (video.isPlaying) {
            setIsPlaying(false);
            updateVideoPlayingStatus(video.id, false);
        }
        handleFrameChange(Math.max(0, Math.min(video.totalFrames - 1, currentFrame + offset)));
    }, [handleFrameChange, updateVideoPlayingStatus]);
    const showDepthFrame = React.useRef<(frame: number) => void>(null);
    const presentDepthFrame = useCallback((frame: number) => {
        const videoId = activeVideoRef.current?.id;
        if (!videoId || imagesDataRef.current[frame]?.isDeletedFrame ||
            (displayedFrame.current?.videoId === videoId && displayedFrame.current.frame === frame)) return;
        displayedFrame.current = {videoId, frame};
        showDepthFrame.current?.(frame);
    }, []);

    const handleFrameDrawn = useCallback((frame: number, preview = false) => {
        EditorModel.playbackImageData = getPlaybackFrame(imagesDataRef.current, EditorModel.latestImagesData, frame);
        presentDepthFrame(frame);
        if (isPlayingRef.current || preview) {
            ViewPortActions.resizeViewPortContent();
            EditorActions.fullRender();
        }
    }, [presentDepthFrame]);

    // 处理视频时间更新
    const lastFrameRef = React.useRef<number>(-1);
    const frameSkipCountRef = React.useRef<number>(0);

    const readPlaybackTime = useCallback(() => {
        const video = activeVideoRef.current;
        if (video?.fileData?.size) {
            return forwardResumeTimeRef.current ?? EditorModel.videoElement?.currentTime ?? null;
        }
        return video?.fps && lastFrameRef.current >= 0 ? lastFrameRef.current / video.fps : null;
    }, []);


    // 处理播放/暂停
    const handlePlayPause = useCallback(async () => {
        if (!activeVideo || !hasVisibleFrames) return;
        const newPlayingStatus = !isPlaying;

        setIsPlaying(newPlayingStatus);
        updateVideoPlayingStatus(activeVideo.id, newPlayingStatus);
        
        if (newPlayingStatus) {
            frameSkipCountRef.current = 0;
            lastFrameRef.current = -1;
        } else {
            // 暂停：用 lastFrameRef（实时值）而非闭包中过时的 activeVideo.currentFrame
            // 注意：不清除 playbackImageData，由 currentFrame effect 统一管理
            const safeFps = activeVideo.fps || 30;
            const presentedTime = forwardResumeTimeRef.current;
            const finalFrame = presentedTime == null
                ? (lastFrameRef.current >= 0 ? lastFrameRef.current : activeVideo.currentFrame)
                : Math.round(presentedTime * safeFps);
            updateVideoCurrentFrame(activeVideo.id, finalFrame, finalFrame / safeFps);
            updateActiveImageIndex(finalFrame);
        }
    }, [activeVideo, hasVisibleFrames, isPlaying, updateVideoPlayingStatus, activeImageIndex, updateActiveImageIndex]);

    // 处理静音切换
    const handleToggleMute = useCallback(() => {
        setIsMuted(prev => !prev);
    }, []);
    const lastUpdateTimeRef = React.useRef<number>(0); // 记录上次更新时间，用于节流
    const lastSidebarUpdateRef = React.useRef<number>(0); // 侧边栏高亮节流
    const handleVideoTimeUpdate = useCallback(
        (time: number, frame: number) => {
            // 从 ref 读取最新值，使此回调身份稳定（deps 仅含稳定的 action creators）
            const currentActiveVideo = activeVideoRef.current;
            if (!currentActiveVideo || imagesDataRef.current[frame]?.isDeletedFrame) return;
            if (isPlayingRef.current && currentActiveVideo.fileData?.size) presentDepthFrame(frame);
            const frameChanged = frame !== lastFrameRef.current;

            // 检测跳帧：如果播放中且帧号跳跃超过阈值，输出警告
            // 重要：如果帧号从大跳到小（比如从300跳到0），说明视频被重置了，应该重置 lastFrameRef
            // 注意：对于高帧率视频（>60fps），requestVideoFrameCallback 可能因主线程繁忙而延迟
            // 导致检测到跳帧，这是正常的，不应该视为错误
            if (isPlayingRef.current && lastFrameRef.current >= 0) {
                const frameDiff = frame - lastFrameRef.current;

                // 如果帧号大幅倒退（超过总帧数的一半），说明视频被重置了
                if (frameDiff < -currentActiveVideo.totalFrames / 2) {
                    // 视频重置，重置帧跟踪
                    lastFrameRef.current = -1;
                    frameSkipCountRef.current = 0;
                } else if (frameDiff > 20) {
                    // 提高阈值到20帧，因为高帧率视频（>60fps）中，跳帧是正常的
                    // 只有在跳帧超过20帧时才输出警告
                    frameSkipCountRef.current++;
                    console.warn(`[VideoEditor] 21. 检测到跳帧! 从帧 ${lastFrameRef.current} 跳到 ${frame} (跳过了 ${frameDiff - 1} 帧)`);
                } else if (frameDiff < -10) {
                    console.warn(`[VideoEditor] 22. 检测到帧倒退! 从帧 ${lastFrameRef.current} 退到 ${frame}`);
                }
                // 移除正常连续帧的日志输出
            }
            lastFrameRef.current = frame;
            if (!frameChanged) return;

            EditorModel.playbackImageData = getPlaybackFrame(imagesDataRef.current, EditorModel.latestImagesData, frame);
            ViewPortActions.resizeViewPortContent();
            EditorActions.fullRender();

            // Controls can refresh at 10 Hz while annotations follow every decoded frame.
            const now = Date.now();
            const timeSinceLastUpdate = now - lastUpdateTimeRef.current;
            const isLastFrame = frame >= currentActiveVideo.totalFrames - 1;
            const shouldUpdate = !isPlayingRef.current || isLastFrame || timeSinceLastUpdate >= 100;

            if (shouldUpdate) {
                lastUpdateTimeRef.current = now;

                updateVideoCurrentFrame(currentActiveVideo.id, frame, time);
            }
            const sidebarTimeSince = now - lastSidebarUpdateRef.current;
            if (frame !== activeImageIndexRef.current && (!isPlayingRef.current || isLastFrame || sidebarTimeSince >= 200)) {
                updateActiveImageIndex(frame);
                lastSidebarUpdateRef.current = now;
            }
        },
        [presentDepthFrame, updateVideoCurrentFrame, updateActiveImageIndex]
    );

    // 计算各部分尺寸
    const timelineHeight = 80;
    const videoAndAnnotationHeight = editorSize.height - timelineHeight; // 视频+标注区域占据除时间轴外的所有空间

    const hasResultPane = Boolean(renderDepthFrame || resultPane);
    const comparisonInteraction = hasResultPane ? onComparisonInteraction : undefined;
    const imageWidth = hasResultPane ? editorSize.width / 2 : editorSize.width;
    const videoPlayerSize: ISize = {
        width: imageWidth,
        height: videoAndAnnotationHeight
    };

    const canvasEditorSize: ISize = {
        width: imageWidth,
        height: videoAndAnnotationHeight
    };

    const timelineSize: ISize = {
        width: editorSize.width,
        height: timelineHeight
    };

    if (!activeVideo) {
        return (
            <div className="VideoEditor">
                <div className="NoVideoMessage">
                    <p>请上传视频文件以开始标注</p>
                </div>
            </div>
        );
    }

    // Memoize annotatedFrames: only recompute when imagesData reference changes,
    // NOT on every render (which happens ~30fps during playback due to Redux updates).
    // During playback, imagesData doesn't change (no new annotations), so this is free.
    const annotatedFrames = useMemo(() => {
        return imagesData.reduce<number[]>((acc, img, index) => {
            if (!img.isDeletedFrame && (img.labelRects.length > 0 || img.labelPoints.length > 0 ||
                img.labelPolygons.length > 0 || img.labelLines.length > 0 || img.depthEstimate)) {
                acc.push(index);
            }
            return acc;
        }, []);
    }, [imagesData]);

    const deletedFrames = useMemo(() => imagesData.flatMap((image, index) =>
        image.isDeletedFrame ? [index] : []), [imagesData]);
    const lastPlayableFrame = useMemo(() => imagesData.length
        ? findPlayableFrame(imagesData, activeVideo.totalFrames - 1, -1)
        : activeVideo.totalFrames - 1, [imagesData, activeVideo.totalFrames]);

    // Memoize keyframes: only recompute when activeVideo.frames changes
    const keyframes = useMemo(() => {
        return Array.from(activeVideo.frames.values())
            .filter(frame => frame.isKeyframe)
            .map(frame => frame.frameNumber);
    }, [activeVideo.frames]);

    const currentImageData = imagesData[activeVideo.currentFrame];
    const activePlaybackSeek = playbackSeek?.videoId === activeVideo.id ? playbackSeek : undefined;
    if (imagesData.length && !hasVisibleFrames) {
        return <div className="VideoEditor"><div className="NoVideoMessage">
            {language === Language.CHINESE ? '没有剩余视频帧' : 'No video frames remaining'}
        </div></div>;
    }

    return (
        <div className="VideoEditor">
            {/* 合并的视频播放和标注区域 */}
            <div className={`VideoAnnotationSection${hasResultPane ? ' with-browser-result' : ''}`}
                data-active-pane={hasResultPane ? activeComparisonPane : undefined}
                onPointerDownCapture={comparisonInteraction}
                onFocusCapture={comparisonInteraction}
                style={{ height: videoAndAnnotationHeight }}>
                {/* 原视频始终显示在标注层下方；提取帧模式暂停时由标注画布显示。 */}
                <div className="VideoPlayerLayer" style={{ visibility: isPlaying || activeVideo.fileData?.size ? 'visible' : 'hidden' }}>
                    {/* Prefer native decoding of the original video; frame sequences remain a fallback when source bytes are unavailable. */}
                    {(!activeVideo.fileData?.size && (activeVideo.preExtractedFrames || activeVideo.sessionId)) ? (
                        <FramePlayer
                            key={activeVideo.id}
                            language={language}
                            frames={activeVideo.preExtractedFrames || EMPTY_FRAMES}
                            sessionId={activeVideo.sessionId}
                            fps={activeVideo.fps}
                            duration={activeVideo.duration}
                            totalFrames={activeVideo.totalFrames}
                            videoSize={activeVideo.videoSize}
                            currentTime={activeVideo.currentTime}
                            currentFrame={activeVideo.currentFrame}
                            playbackSeek={activePlaybackSeek}
                            isPlaying={isPlaying}
                            onTimeUpdate={handleVideoTimeUpdate}
                            onLoadedMetadata={handleVideoMetadataLoaded}
                            onFirstFrameDrawn={handleFirstFrameDrawn}
                            onFrameDrawn={presentDepthFrame}
                            frameForPlayback={frameForPlayback}
                            onPlayPause={handlePlayPause}
                            onFrameReady={handleFrameReady}
                        />
                    ) : (
                        <VideoPlayer
                            language={language}
                            videoSrc={videoUrl}
                            onFrameDrawn={handleFrameDrawn}
                            frameForPlayback={frameForPlayback}
                            totalFrames={activeVideo.totalFrames}
                            currentTime={activeVideo.currentTime}
                            currentFrame={activeVideo.currentFrame}
                            playbackSeek={activePlaybackSeek}
                            fps={activeVideo.fps}
                            scrubFrameRef={scrubFrameRef}
                            onScrubFrameRef={nativeScrubRef}
                            forwardResumeTimeRef={forwardResumeTimeRef}
                            size={videoPlayerSize}
                            onTimeUpdate={handleVideoTimeUpdate}
                            onLoadedMetadata={handleVideoMetadataLoaded}
                            onFirstFrameDrawn={handleFirstFrameDrawn}
                            onPlay={() => {
                                setIsPlaying(true);
                                updateVideoPlayingStatus(activeVideo.id, true);
                            }}
                            onPause={() => {
                                setIsPlaying(false);
                                if (activeVideo) {
                                    updateVideoPlayingStatus(activeVideo.id, false);
                                    const finalFrame = frameForPlayback(activeVideo.totalFrames - 1, -1);
                                    if (finalFrame < 0) return;
                                    const endTime = finalFrame === activeVideo.totalFrames - 1
                                        ? EditorModel.videoElement?.currentTime ?? activeVideo.duration
                                        : finalFrame / activeVideo.fps;
                                    updateVideoCurrentFrame(activeVideo.id, finalFrame, endTime);
                                    updateActiveImageIndex(finalFrame);
                                }
                                // playbackImageData 由 currentFrame effect 统一管理
                            }}
                            onPlayPause={handlePlayPause}
                            isPlaying={isPlaying}
                            defaultMuted={isMuted}
                            processingProgress={0}
                        />
                    )}
                </div>

                {/* 顶层：标注编辑器 */}
                <div className={`AnnotationLayer ${isPlaying ? 'video-playing' : ''} ${activeVideo.fileData?.size ? 'native-video-visible' : ''}`}>
                    {currentImageData && !currentImageData.isDeletedFrame && activeVideo.videoSize.width > 0 && (
                        <Editor
                            size={canvasEditorSize}
                            imageData={currentImageData}
                        />
                    )}
                </div>
                {renderDepthFrame ? <VideoDepthFrames key={activeVideo.id} ref={showDepthFrame}
                    initialFrame={displayedFrame.current?.videoId === activeVideo.id
                        ? displayedFrame.current.frame : activeVideo.currentFrame}
                    images={imagesData} renderFrame={renderDepthFrame}/> : resultPane}
            </div>

            {/* 底部：时间轴 */}
            <div className="TimelineSection" style={{ height: timelineHeight }}>
                <VideoTimeline
                    key={activeVideo.id}
                    duration={activeVideo.duration}
                    currentTime={activeVideo.currentTime}
                    frames={activeVideo.totalFrames}
                    currentFrame={activeVideo.currentFrame}
                    fps={activeVideo.fps}
                    onFrameChange={handleFrameChange}
                    scrubFrameRef={scrubFrameRef}
                    onFrameStep={handleFrameStep}
                    size={timelineSize}
                    isPlaying={isPlaying}
                    readPlaybackTime={readPlaybackTime}
                    keyframes={keyframes}
                    annotatedFrames={annotatedFrames}
                    deletedFrames={deletedFrames}
                    lastPlayableFrame={lastPlayableFrame}
                    onPlayPause={handlePlayPause}
                    isMuted={isMuted}
                    onToggleMute={handleToggleMute}
                />
            </div>
        </div>
    );
};

const mapStateToProps = (state: AppState) => ({
    activeVideo: state.video?.activeVideo || null,
    imagesData: state.labels.imagesData,
    activeImageIndex: state.labels.activeImageIndex,
    language: state.general.language
});

const mapDispatchToProps = {
    updateVideoCurrentFrame: updateVideoCurrentFrameAction,
    updateVideoPlayingStatus: updateVideoPlayingStatusAction,
    updateVideoMetadata: updateVideoMetadataAction,
    updateImageDataById: updateImageDataByIdAction,
    updateImageData: updateImageDataAction,
    updateActiveImageIndex: updateActiveImageIndexAction,
    addImageData: addImageDataAction,
    toggleImageSelection: toggleImageSelectionAction
};

export default connect(mapStateToProps, mapDispatchToProps)(VideoEditor);
