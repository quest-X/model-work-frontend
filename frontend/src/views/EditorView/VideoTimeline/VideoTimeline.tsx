import React, { useRef, useEffect, useState, useCallback } from 'react';
import './VideoTimeline.scss';
import { ISize } from '../../../interfaces/ISize';
import { Language, LanguageConfig } from '../../../data/LanguageConfig';
import { connect } from 'react-redux';
import { AppState } from '../../../store';
import { store } from '../../../index';
import { selectImageRange, selectAllImages } from '../../../store/labels/actionCreators';

/** 选区范围（帧号，闭区间） */
export interface FrameRange {
    startFrame: number;
    endFrame: number;
}

/**
 * 全局可读的当前选区范围。EditorTopNavigationBar 读此值决定推理按钮文案。
 * 更新时 dispatch 'timelineRangeChange' CustomEvent 让订阅者 re-render。
 */
let _currentRange: FrameRange | null = null;
export function getTimelineRange(): FrameRange | null { return _currentRange; }
function setGlobalRange(r: FrameRange | null) {
    _currentRange = r;
    window.dispatchEvent(new CustomEvent('timelineRangeChange', { detail: r }));
}

const EMPTY_FRAME_MARKERS: number[] = [];

interface IProps {
    duration: number; // 视频总时长（秒）
    currentTime: number; // 当前播放时间（秒）
    frames: number; // 总帧数
    currentFrame: number; // 当前帧
    fps: number; // 帧率
    onFrameChange: (frame: number, commit?: boolean) => void;
    scrubFrameRef?: React.MutableRefObject<number | null>;
    onFrameStep?: (offset: number) => void;
    size?: ISize; // 时间轴大小
    isPlaying?: boolean; // 是否正在播放
    readPlaybackTime?: () => number | null;
    keyframes?: number[]; // 关键帧位置数组
    annotatedFrames?: number[]; // 已标注的帧数组
    deletedFrames?: number[];
    lastPlayableFrame?: number;
    onPlayPause?: () => void; // 播放/暂停回调
    isMuted?: boolean; // 是否静音
    onToggleMute?: () => void; // 切换静音回调
    language: Language;
}

export const VideoTimeline: React.FC<IProps> = ({
    duration,
    currentTime,
    frames,
    currentFrame,
    fps,
    onFrameChange,
    scrubFrameRef,
    onFrameStep,
    size,
    isPlaying = false,
    readPlaybackTime,
    keyframes = EMPTY_FRAME_MARKERS,
    annotatedFrames = EMPTY_FRAME_MARKERS,
    deletedFrames = EMPTY_FRAME_MARKERS,
    lastPlayableFrame = frames - 1,
    onPlayPause,
    isMuted = true,
    onToggleMute,
    language,
}) => {
    const texts = LanguageConfig[language];
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const draggingRef = useRef(false);
    const [hoverTime, setHoverTime] = useState<number | null>(null);
    const pendingSeekRef = useRef<number | null>(null);
    const seekAnimationRef = useRef<number | null>(null);
    const frameChangeRef = useRef(onFrameChange);
    frameChangeRef.current = onFrameChange;
    const currentFrameRef = useRef(currentFrame);
    currentFrameRef.current = currentFrame;
    const playingRef = useRef(isPlaying);
    playingRef.current = isPlaying;

    const flushSeek = useCallback((commit = false) => {
        if (seekAnimationRef.current !== null) cancelAnimationFrame(seekAnimationRef.current);
        seekAnimationRef.current = null;
        const frame = pendingSeekRef.current;
        pendingSeekRef.current = null;
        if (frame === null) return;
        if (commit && (playingRef.current || scrubFrameRef)) frameChangeRef.current(frame, true);
        else if (playingRef.current || scrubFrameRef || frame !== currentFrameRef.current) frameChangeRef.current(frame);
    }, [scrubFrameRef]);

    useEffect(() => () => {
        if (seekAnimationRef.current !== null) cancelAnimationFrame(seekAnimationRef.current);
        if (scrubFrameRef) scrubFrameRef.current = null;
    }, [scrubFrameRef]);

    // ===== Shift+拖拽范围选区 =====
    const [selectionRange, setSelectionRange] = useState<FrameRange | null>(null);
    const [isRangeSelecting, setIsRangeSelecting] = useState(false);
    const rangeAnchorRef = useRef<number | null>(null); // 选区锚点帧
    const selectTimelineRange = (range: FrameRange | null) => {
        setSelectionRange(range);
        store.dispatch(range ? selectImageRange(range.startFrame, range.endFrame) : selectAllImages(false));
    };

    /** 像素 → 帧号 */
    const xToFrame = useCallback((clientX: number): number => {
        const canvas = canvasRef.current;
        if (!canvas) return 0;
        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const ratio = Math.max(0, Math.min(1, x / rect.width));
        return Math.min(Math.round(ratio * (frames - 1)), frames - 1);
    }, [frames]);

    const drawBackground = useCallback((canvas: HTMLCanvasElement) => {

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const width = canvas.width;
        const height = canvas.height;

        // 清空画布
        ctx.clearRect(0, 0, width, height);

        // 绘制背景
        ctx.fillStyle = '#1e1e1e';
        ctx.fillRect(0, 0, width, height);
        if (deletedFrames.length) {
            const frameWidth = width / Math.max(1, frames - 1);
            ctx.fillStyle = '#444';
            deletedFrames.forEach(frame => {
                ctx.fillRect(Math.max(0, (frame - 0.5) * frameWidth), 0, Math.max(1, frameWidth), height - 30);
            });
        }

        // ===== 绘制选区高亮 =====
        if (selectionRange) {
            const x1 = frames > 1 ? (selectionRange.startFrame / (frames - 1)) * width : 0;
            const x2 = frames > 1 ? (selectionRange.endFrame / (frames - 1)) * width : width;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.fillRect(x1, 0, x2 - x1, height - 30);
            // 选区边界线
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.lineWidth = 1;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(x1, 0); ctx.lineTo(x1, height - 30);
            ctx.moveTo(x2, 0); ctx.lineTo(x2, height - 30);
            ctx.stroke();
        }

        // 绘制刻度线
        const pixelsPerSecond = duration > 0 ? width / duration : 0;

        // 动态计算时间标签间隔，避免文字重叠
        const minLabelSpacing = 40;
        const minTimeInterval = minLabelSpacing / pixelsPerSecond;

        const labelInterval = [5, 10, 30, 60, 300].find(interval => minTimeInterval <= interval) ?? 600;

        const tickInterval = Math.max(1, labelInterval / 5);

        ctx.strokeStyle = '#444';
        ctx.fillStyle = '#999';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';

        for (let i = 0; i <= duration; i += tickInterval) {
            const x = i * pixelsPerSecond;
            const isLabelTick = i % labelInterval === 0;
            const tickHeight = isLabelTick ? 15 : 8;

            ctx.beginPath();
            ctx.moveTo(x, height - tickHeight);
            ctx.lineTo(x, height);
            ctx.stroke();

            if (isLabelTick) {
                const minutes = Math.floor(i / 60);
                const seconds = i % 60;
                const timeText = `${minutes}:${seconds.toString().padStart(2, '0')}`;
                ctx.fillText(timeText, x, height - 20);
            }
        }

        // 绘制已标注的帧（绿色标记）
        ctx.fillStyle = 'rgba(76, 175, 80, 0.5)';
        annotatedFrames.forEach(frame => {
            const x = frames > 1 ? (frame / (frames - 1)) * width : 0;
            ctx.fillRect(x - 1, 0, 2, height - 30);
        });

        // 绘制关键帧标记（黄色小菱形）
        ctx.fillStyle = '#ffd700';
        keyframes.forEach(frame => {
            const x = frames > 1 ? (frame / (frames - 1)) * width : 0;
            const y = height - 35;

            ctx.beginPath();
            ctx.moveTo(x, y - 4);
            ctx.lineTo(x + 4, y);
            ctx.lineTo(x, y + 4);
            ctx.lineTo(x - 4, y);
            ctx.closePath();
            ctx.fill();
        });

    }, [duration, frames, keyframes, annotatedFrames, deletedFrames, selectionRange]);

    const backgroundRef = useRef<{draw: typeof drawBackground; canvas: HTMLCanvasElement} | null>(null);
    const drawTimeline = useCallback((playbackTime?: number | null) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const {width, height} = canvas;
        // 极窄布局下容器可能先量到 0 宽，此时 0 尺寸画布无法作为 drawImage 源。
        if (width === 0 || height === 0) return;
        let background = backgroundRef.current;
        if (!background || background.draw !== drawBackground ||
            background.canvas.width !== width || background.canvas.height !== height) {
            const layer = document.createElement('canvas');
            layer.width = width;
            layer.height = height;
            drawBackground(layer);
            background = {draw: drawBackground, canvas: layer};
            backgroundRef.current = background;
        }
        // Playback and hover reuse the ticks and annotation markers.
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(background.canvas, 0, 0);

        // 绘制播放进度条
        const pointerTime = (isDragging ? hoverTime : null) ?? playbackTime;
        const displayTime = pointerTime ?? currentTime;
        const displayFrame = pointerTime == null ? currentFrame : pointerTime * fps;
        const progress = frames > 1 ? displayFrame / (frames - 1) : 0;
        const currentX = Math.max(0, Math.min(progress * width, width));
        ctx.fillStyle = 'rgba(33, 150, 243, 0.3)';
        ctx.fillRect(0, 0, currentX, height - 30);

        // 绘制当前时间指针
        ctx.strokeStyle = '#2196f3';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(currentX, 0);
        ctx.lineTo(currentX, height);
        ctx.stroke();

        // 绘制指针底部的三角形（朝上）
        ctx.fillStyle = '#2196f3';
        ctx.beginPath();
        ctx.moveTo(currentX, height);
        ctx.lineTo(currentX - 6, height - 10);
        ctx.lineTo(currentX + 6, height - 10);
        ctx.closePath();
        ctx.fill();

        // 如果鼠标悬停，显示悬停时间
        if (hoverTime !== null) {
            ctx.textAlign = 'center';
            const hoverX = duration > 0 ? (hoverTime / duration) * width : 0;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.lineWidth = 1;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(hoverX, 0);
            ctx.lineTo(hoverX, height - 30);
            ctx.stroke();
            ctx.setLineDash([]);

            const hoverMinutes = Math.floor(hoverTime / 60);
            const hoverSeconds = Math.floor(hoverTime % 60);
            const hoverFrame = Math.min(Math.round(hoverTime * fps), frames - 1);
            const hoverText = `${hoverMinutes}:${hoverSeconds.toString().padStart(2, '0')} (Frame ${hoverFrame})`;

            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.fillRect(hoverX - 60, 15, 120, 20);
            ctx.fillStyle = '#fff';
            ctx.font = '11px sans-serif';
            ctx.fillText(hoverText, hoverX, 28);
        }

        // 绘制右上角时间信息
        ctx.fillStyle = '#fff';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'right';
        const currentMinutes = Math.floor(displayTime / 60);
        const currentSeconds = Math.floor(displayTime % 60);
        const timeText = `${currentMinutes}:${currentSeconds.toString().padStart(2, '0')} / ${Math.floor(duration / 60)}:${Math.floor(duration % 60).toString().padStart(2, '0')}`;
        ctx.fillText(timeText, width - 10, 20);

    }, [drawBackground, duration, currentTime, frames, currentFrame, fps, hoverTime, isDragging]);

    // 处理时间跳转
    const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>, phase: 'press' | 'move' | 'release' = 'move') => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const time = (x / rect.width) * duration;
        const clampedTime = Math.max(0, Math.min(duration, time));
        const frame = Math.min(Math.round(clampedTime * fps), frames - 1);
        if (scrubFrameRef) scrubFrameRef.current = phase === 'release' ? null : frame;
        pendingSeekRef.current = frame;
        if (phase !== 'move') {
            setHoverTime(clampedTime);
            flushSeek(phase === 'release');
        } else if (seekAnimationRef.current === null) {
            seekAnimationRef.current = requestAnimationFrame(() => flushSeek());
        }
    };


    // ===== 鼠标事件 =====

    const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (e.button !== 0) return;
        if (e.shiftKey) {
            // Shift+mousedown：以当前播放帧为 startFrame（seed frame），
            // 鼠标点击位置为 endFrame，开始拖拽调整 endFrame。
            const clickedFrame = xToFrame(e.clientX);
            rangeAnchorRef.current = currentFrame; // 锁定 start = 当前帧
            setIsRangeSelecting(true);
            selectTimelineRange({
                startFrame: Math.min(currentFrame, clickedFrame),
                endFrame: Math.max(currentFrame, clickedFrame),
            });
            return; // 不触发 seek
        }
        draggingRef.current = true;
        setIsDragging(true);
        handleSeek(e, 'press');
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const time = (x / rect.width) * duration;
        setHoverTime(Math.max(0, Math.min(duration, time)));

        if (isRangeSelecting && rangeAnchorRef.current !== null) {
            const frame = xToFrame(e.clientX);
            const anchor = rangeAnchorRef.current; // = currentFrame (seed frame)
            selectTimelineRange({
                startFrame: Math.min(anchor, frame),
                endFrame: Math.max(anchor, frame),
            });
            return;
        }

        if (draggingRef.current) {
            handleSeek(e);
        }
    };

    const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (isRangeSelecting) {
            setIsRangeSelecting(false);
            rangeAnchorRef.current = null;
            // 选区太小（<2帧）时清除
            if (selectionRange && selectionRange.endFrame === selectionRange.startFrame) {
                selectTimelineRange(null);
            }
            return;
        }
        if (draggingRef.current) handleSeek(e, 'release');
        draggingRef.current = false;
        setIsDragging(false);
    };

    const handleMouseLeave = () => {
        if (isRangeSelecting) {
            setIsRangeSelecting(false);
            rangeAnchorRef.current = null;
        }
        if (scrubFrameRef?.current != null) {
            pendingSeekRef.current = scrubFrameRef.current;
            scrubFrameRef.current = null;
        }
        flushSeek(true);
        draggingRef.current = false;
        setIsDragging(false);
        setHoverTime(null);
    };

    // 键盘快捷键
    useEffect(() => {
        const step = (e: KeyboardEvent, offset: number) => {
            e.preventDefault();
            if (onFrameStep) {
                onFrameStep(offset);
            } else {
                const next = Math.max(0, Math.min(frames - 1, currentFrameRef.current + offset));
                currentFrameRef.current = next;
                frameChangeRef.current(next);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey ||
                e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
                e.target instanceof HTMLSelectElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) {
                return;
            }

            // Esc 清除选区
            if (e.key === 'Escape' && selectionRange) {
                e.preventDefault();
                selectTimelineRange(null);
                return;
            }

            switch (e.key) {
                case 'ArrowLeft':
                    step(e, -1);
                    break;
                case 'ArrowRight':
                    step(e, 1);
                    break;
                case 'a':
                case 'A':
                case ',':
                    step(e, -10);
                    break;
                case 'd':
                case 'D':
                case '.':
                    step(e, 10);
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [frames, onFrameStep, selectionRange]);

    // 工具栏读取同一个选区，推理数量与画布高亮保持一致。
    useEffect(() => () => { setGlobalRange(null); }, []);
    useEffect(() => { setGlobalRange(selectionRange); }, [selectionRange]);

    // 图像列表选中 → 更新时间线灰色选区
    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (!detail) { setSelectionRange(null); return; }
            const { startIndex, endIndex } = detail as { startIndex: number; endIndex: number };
            if (startIndex < 0 || endIndex < 0 || (startIndex === endIndex && frames !== 1)) {
                setSelectionRange(null);
                return;
            }
            setSelectionRange({
                startFrame: Math.min(startIndex, endIndex),
                endFrame: Math.max(startIndex, endIndex),
            });
        };
        window.addEventListener('opensight:image-selection-changed', handler);
        return () => window.removeEventListener('opensight:image-selection-changed', handler);
    }, [frames]);

    const drawTimelineRef = useRef(drawTimeline);
    drawTimelineRef.current = drawTimeline;

    useEffect(() => {
        if (!isPlaying || !readPlaybackTime) drawTimeline();
    }, [drawTimeline, isPlaying, readPlaybackTime]);

    useEffect(() => {
        if (!isPlaying || !readPlaybackTime) return undefined;
        let lastTime: number | null | undefined;
        let lastDraw: typeof drawTimeline | undefined;
        const paint = () => {
            const time = readPlaybackTime();
            const draw = drawTimelineRef.current;
            if (time !== lastTime || draw !== lastDraw) {
                draw(time);
                lastTime = time;
                lastDraw = draw;
            }
            animation = requestAnimationFrame(paint);
        };
        let animation = requestAnimationFrame(paint);
        return () => cancelAnimationFrame(animation);
    }, [isPlaying, readPlaybackTime]);

    // 设置画布大小
    useEffect(() => {
        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return undefined;

        const updateSize = () => {
            const rect = container.getBoundingClientRect();
            const width = Math.max(0, Math.round(rect.width));
            const height = size?.height || 60;
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            drawTimelineRef.current(isPlaying ? readPlaybackTime?.() : null);
        };

        updateSize();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
        observer?.observe(container);
        window.addEventListener('resize', updateSize);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', updateSize);
        };
    }, [size?.width, size?.height, isPlaying, readPlaybackTime]);

    return (
        <div className="VideoTimeline" ref={containerRef}>
            <canvas
                ref={canvasRef}
                className="TimelineCanvas"
                onPointerDown={event => {
                    if (event.pointerType === 'mouse' && event.button === 0 && !event.shiftKey) {
                        event.currentTarget.setPointerCapture(event.pointerId);
                    }
                }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseLeave}
                onLostPointerCapture={() => { if (draggingRef.current) handleMouseLeave(); }}
            />
            <div className="TimelineControls">
                <div className="LeftInfo">
                    <span data-video-fps={fps}>{language === 'zh' ? '帧率' : 'FPS'}: {Math.round(fps)}</span>
                    {/* 当前帧号用固定宽度顶住，播放时后面的“/ 总帧数”不会跟着左右移动。 */}
                    <span>
                        {texts.video.frame + ': '}
                        <span
                            className='FrameCounter'
                            style={{minWidth: `${String(frames).length}ch`}}
                        >
                            {currentFrame + 1}
                        </span>
                        {' / '}{frames}
                    </span>
                </div>

                {/* 播放和静音按钮 - 居中显示 */}
                <div className="CenterControls">
                    {onPlayPause && (
                        <button onClick={onPlayPause} className="PlayPauseButton">
                            {isPlaying
                                ? '⏸ ' + texts.video.pause
                                : currentFrame >= lastPlayableFrame
                                    ? '↺ ' + texts.video.replay
                                    : '▶ ' + texts.video.play}
                        </button>
                    )}
                    {onToggleMute && (
                        <button
                            onClick={onToggleMute}
                            className="MuteButton"
                            title={isMuted ? texts.video.unmute : texts.video.mute}
                            aria-label={isMuted ? texts.video.unmute : texts.video.mute}
                        >
                            {isMuted ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M16.5 12C16.5 10.23 15.48 8.71 14 7.97V10.18L16.45 12.63C16.48 12.43 16.5 12.22 16.5 12Z" fill="currentColor"/>
                                    <path d="M19 12C19 12.94 18.8 13.82 18.46 14.64L19.97 16.15C20.63 14.91 21 13.5 21 12C21 7.72 18.01 4.14 14 3.23V5.29C16.89 6.15 19 8.83 19 12Z" fill="currentColor"/>
                                    <path d="M4.27 3L3 4.27L7.73 9H3V15H7L12 20V13.27L16.25 17.52C15.58 18.04 14.83 18.45 14 18.7V20.76C15.38 20.45 16.63 19.81 17.69 18.95L19.73 21L21 19.73L12 10.73L4.27 3ZM12 4L9.91 6.09L12 8.18V4Z" fill="currentColor"/>
                                </svg>
                            ) : (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M3 9V15H7L12 20V4L7 9H3Z" fill="currentColor"/>
                                    <path d="M16.5 12C16.5 10.23 15.48 8.71 14 7.97V16.03C15.48 15.29 16.5 13.77 16.5 12Z" fill="currentColor"/>
                                    <path d="M14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z" fill="currentColor"/>
                                </svg>
                            )}
                        </button>
                    )}
                </div>

                <div className="RightInfo">
                    <div className="HelpText">
                        <span>{texts.video.shortcutMove1}</span>
                        <span>{texts.video.shortcutPlayPause}</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

const mapStateToProps = (state: AppState) => ({
    language: state.general.language
});

export default connect(mapStateToProps)(VideoTimeline);
