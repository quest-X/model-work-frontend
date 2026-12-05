import { store } from '../../index';
import { QueueItem, QueueItemType, QueueItemStatus } from '../../store/queue/types';
import { ImageData } from '../../store/labels/types';
import { setActiveQueueItem, updateQueueItem } from '../../store/queue/actionCreators';
import { updateImageData, updateActiveImageIndex, selectAllImages } from '../../store/labels/actionCreators';
import {
    addVideoData,
    removeVideoData,
    updateActiveVideoIndex,
    updateVideoMode,
} from '../../store/video/actionCreators';
import { ImageRepository } from '../imageRepository/ImageRepository';
import { ImageDataUtil } from '../../utils/ImageDataUtil';
import { VideoData, VideoState } from '../../store/video/types';
import { EditorModel } from '../../staticModels/EditorModel';
import { TaskTracker } from '../../services/TaskTracker';
import type { TaskHandle } from '../../services/TaskTracker';
import { TaskType } from '../../store/tasks/types';
import { LanguageConfig } from '../../data/LanguageConfig';
import { FrameExtractorService } from '../../services/FrameExtractorService';
import { getEngineBaseUrl } from '../../utils/DefaultBackendUrl';
import {updateProjectData} from '../../store/general/actionCreators';
import {isDemoMode} from '../../demo/DemoMode';
import {RestoreFlag, UndoStack} from '../undo/UndoStack';

type VideoRuntime = {
    sessionId?: string;
    metadata?: QueueItem['extractionMetadata'];
};

type PreparedVideoSwitch = {
    targetItem: QueueItem;
    videoData: VideoData;
    sessionId?: string;
    queueUpdates?: Partial<QueueItem>;
};

type PreparedQueueSwitch =
    | {kind: 'video'; video: PreparedVideoSwitch}
    | {kind: 'images'; images: ImageData[]};

type ResolvedVideoSession = {
    sessionId?: string;
    stale: boolean;
};

type ActiveSwitch = {
    generation: number;
    task: TaskHandle;
};

export class QueueActions {
    private static switchGeneration = 0;
    private static activeSwitch?: ActiveSwitch;

    private static setVideoRuntimeGlobals(sessionId?: string, frames?: File[]): void {
        EditorModel.videoSessionId = sessionId || '';
        EditorModel.videoFrameFiles = frames ? [...frames] : [];
        EditorModel.preloadedImageCache = new Map();
        EditorModel.videoFrameImage = null;
        EditorModel.playbackImageData = null;
        EditorModel.latestImagesData = null;
    }

    private static async reopenVideoRuntime(targetItem: QueueItem): Promise<VideoRuntime> {
        if (targetItem.file?.size) {
            try {
                const result = await FrameExtractorService.openSession(targetItem.file);
                return {
                    sessionId: result.sessionId,
                    metadata: {
                        fps: result.fps,
                        duration: result.duration,
                        totalFrames: result.totalFrames,
                        width: result.width,
                        height: result.height,
                    },
                };
            } catch (error) {
                // Local source files remain usable by raw_browser_mode while the
                // engine is unavailable, so annotations can still be recovered.
                console.warn('[QueueActions] 视频会话重建失败，回退浏览器播放:', error);
            }
        }
        return {metadata: targetItem.extractionMetadata};
    }

    private static async validateVideoSession(sessionId: string): Promise<boolean> {
        try {
            const response = await fetch(
                `${getEngineBaseUrl()}/extraction-status/${encodeURIComponent(sessionId)}`,
                {method: 'GET'},
            );
            return response.ok;
        } catch (_error) {
            return false;
        }
    }

    private static resolveVideoSession(
        targetItem: QueueItem,
        videoState: VideoState
    ): string | undefined {
        const storedTarget = store.getState().queue.items.find(item => item.id === targetItem.id);
        const existingVideo = videoState.videos
            .filter(video => video.id === targetItem.id)
            .pop();
        const ownedSessionId = targetItem.videoSessionId
            || storedTarget?.videoSessionId
            || existingVideo?.sessionId;
        if (ownedSessionId) return ownedSessionId;

        const legacyGlobalSessionId = EditorModel.videoSessionId || undefined;
        if (!legacyGlobalSessionId) return undefined;

        const globalSessionBelongsToDifferentVideo = videoState.videos.some(video =>
            video.id !== targetItem.id && video.sessionId === legacyGlobalSessionId
        );
        if (globalSessionBelongsToDifferentVideo) return undefined;

        const isInitialOrCurrentVideo = videoState.videos.length === 0
            || videoState.activeVideo?.id === targetItem.id;
        return isInitialOrCurrentVideo ? legacyGlobalSessionId : undefined;
    }

    private static async resolveUsableVideoSession(
        targetItem: QueueItem,
        videoState: VideoState,
    ): Promise<ResolvedVideoSession> {
        if (isDemoMode) return {stale: true};
        const sessionId = QueueActions.resolveVideoSession(targetItem, videoState);
        if (!sessionId) return {stale: false};
        const usable = await QueueActions.validateVideoSession(sessionId);
        return usable ? {sessionId, stale: false} : {stale: true};
    }

    private static shouldReopenVideo(targetItem: QueueItem, staleSession: boolean): boolean {
        const needsRuntime = !targetItem.extractedFrames || staleSession;
        return !isDemoMode && needsRuntime && Boolean(targetItem.file?.size);
    }

    private static createVideoData(
        targetItem: QueueItem, sessionId: string | undefined, cachedData: ImageData[] | null,
    ): VideoData {
        const meta = targetItem.extractionMetadata;
        let extractedFrames = targetItem.extractedFrames;
        if (sessionId || !targetItem.file?.size) {
            if (!meta || !Number.isInteger(meta.totalFrames) ||
                ![meta.totalFrames, meta.fps, meta.width, meta.height, meta.duration]
                    .every(value => Number.isFinite(value) && value > 0)) {
                throw new Error('视频元信息缺失或无效，请重新打开视频');
            }
        }
        if (!sessionId && !targetItem.file?.size) {
            const candidates = [extractedFrames, cachedData?.map(image => image.fileData)];
            extractedFrames = candidates.find(frames => frames && frames.length >= meta.totalFrames &&
                Array.from({length: meta.totalFrames}, (_, index) => frames[index])
                    .every(file => file?.size > 0));
            if (!extractedFrames) {
                throw new Error('视频源当前不可用，请重新选择原视频或恢复有效会话');
            }
        }
        // Placeholder files represent confirmed sessions or complete frame sets.
        const sourceFile = targetItem.file || new File([], targetItem.name, {type: 'video/mp4'});
        if (!meta?.fps) {
            console.warn('[QueueActions] fps 缺失，使用默认值 30');
        }
        return {
            id: targetItem.id,
            fileData: sourceFile,
            loadStatus: !!meta,
            duration: meta?.duration || 0,
            fps: meta?.fps || 30,
            totalFrames: meta?.totalFrames || 0,
            videoSize: meta
                ? { width: meta.width, height: meta.height }
                : { width: 0, height: 0 },
            currentFrame: 0,
            currentTime: 0,
            isPlaying: false,
            frames: new Map(),
            preExtractedFrames: extractedFrames,
            sessionId,
        };
    }

    private static activateVideoData(videoData: VideoData, videoState: VideoState): void {
        const existingVideos = videoState.videos.filter(video => video.id === videoData.id);
        const reusableVideoIndex = videoState.videos.findIndex(video =>
            video.id === videoData.id && video.sessionId === videoData.sessionId
        );
        if (existingVideos.length === 1 && reusableVideoIndex >= 0) {
            store.dispatch(updateActiveVideoIndex(reusableVideoIndex));
            return;
        }
        if (existingVideos.length > 0) {
            store.dispatch(removeVideoData(videoData.id));
        }
        store.dispatch(addVideoData(videoData));
    }

    private static restoreVideoImages(
        targetItem: QueueItem,
        cachedData: ImageData[] | null,
    ): void {
        if (cachedData) {
            store.dispatch(updateImageData(cachedData));
            store.dispatch(updateActiveImageIndex(0));
        } else if (targetItem.extractedFrames) {
            store.dispatch(updateImageData(
                targetItem.extractedFrames.map(f => ImageDataUtil.createImageDataFromFileData(f))
            ));
            store.dispatch(updateActiveImageIndex(0));
        } else if (targetItem.extractionMetadata) {
            // Raw-browser fallback still needs a durable timeline immediately.
            // VideoEditor will replace these placeholders as frames decode.
            const placeholders: ImageData[] = [];
            for (let i = 0; i < targetItem.extractionMetadata.totalFrames; i++) {
                placeholders.push(ImageDataUtil.createImageDataFromFileData(
                    new File([], `frame_${String(i).padStart(6, '0')}.jpg`, { type: 'image/jpeg' })
                ));
            }
            store.dispatch(updateImageData(placeholders));
            store.dispatch(updateActiveImageIndex(0));
        }
    }

    private static resolveVideoSource(
        targetItem: QueueItem, storedTarget: QueueItem | undefined, videoState: VideoState,
    ): QueueItem {
        const existing = videoState.videos.filter(video => video.id === targetItem.id).pop();
        const sourceFiles = [targetItem.file, storedTarget?.file, existing?.fileData];
        return {
            ...targetItem,
            file: sourceFiles.find(file => file?.size) || sourceFiles.find(Boolean),
            extractedFrames: targetItem.extractedFrames || storedTarget?.extractedFrames || existing?.preExtractedFrames,
            extractionMetadata: targetItem.extractionMetadata || storedTarget?.extractionMetadata || (existing ? {
                fps: existing.fps, duration: existing.duration, totalFrames: existing.totalFrames,
                width: existing.videoSize.width, height: existing.videoSize.height,
            } : undefined),
        };
    }

    private static async prepareVideoSwitch(
        targetItem: QueueItem,
        cachedData: ImageData[] | null,
    ): Promise<PreparedVideoSwitch> {
        const state = store.getState();
        const storedTarget = state.queue.items.find(item => item.id === targetItem.id);
        let runtimeTarget = QueueActions.resolveVideoSource(targetItem, storedTarget, state.video);
        const resolvedSession = await QueueActions.resolveUsableVideoSession(
            targetItem,
            state.video,
        );
        let sessionId = resolvedSession.sessionId;
        let queueUpdates: Partial<QueueItem> | undefined;
        if (!sessionId && QueueActions.shouldReopenVideo(runtimeTarget, resolvedSession.stale)) {
            const reopened = await QueueActions.reopenVideoRuntime(runtimeTarget);
            sessionId = reopened.sessionId;
            runtimeTarget = {
                ...runtimeTarget,
                videoSessionId: sessionId,
                extractionMetadata: reopened.metadata || runtimeTarget.extractionMetadata,
            };
            if (sessionId) {
                queueUpdates = {
                    videoSessionId: sessionId,
                    extractionMetadata: runtimeTarget.extractionMetadata,
                };
            }
        }
        if (resolvedSession.stale && !sessionId
            && (targetItem.videoSessionId || storedTarget?.videoSessionId)) {
            queueUpdates = {videoSessionId: undefined};
            runtimeTarget = {...runtimeTarget, videoSessionId: undefined};
        }
        if (sessionId && !queueUpdates
            && !targetItem.videoSessionId && !storedTarget?.videoSessionId) {
            queueUpdates = {videoSessionId: sessionId};
        }

        const videoData = QueueActions.createVideoData(runtimeTarget, sessionId, cachedData);
        return {
            targetItem: {...runtimeTarget, extractedFrames: videoData.preExtractedFrames},
            videoData, sessionId, queueUpdates,
        };
    }

    private static commitVideoSwitch(
        prepared: PreparedVideoSwitch,
        cachedData: ImageData[] | null,
    ): void {
        const {targetItem, videoData, sessionId, queueUpdates} = prepared;
        if (queueUpdates) {
            store.dispatch(updateQueueItem(targetItem.id, queueUpdates));
        }
        QueueActions.setVideoRuntimeGlobals(sessionId, targetItem.extractedFrames);
        store.dispatch(updateVideoMode(true));
        QueueActions.activateVideoData(videoData, store.getState().video);
        ImageRepository.setActiveFileId(targetItem.id);
        QueueActions.restoreVideoImages(targetItem, cachedData);
        store.dispatch(selectAllImages(false));
    }

    private static prepareNonVideoSwitch(targetItem: QueueItem, cachedData: ImageData[] | null): PreparedQueueSwitch {
        if (cachedData) return {kind: 'images', images: cachedData};
        const files = targetItem.type === QueueItemType.FOLDER
            ? targetItem.files
            : targetItem.file ? [targetItem.file] : undefined;
        if (!files) throw new Error('队列源文件缺失，请重新选择图像或文件夹');
        return {kind: 'images', images: files.map(file => ImageDataUtil.createImageDataFromFileData(file))};
    }

    private static switchToNonVideo(targetItem: QueueItem, imagesData: ImageData[]): void {
        QueueActions.setVideoRuntimeGlobals();
        store.dispatch(updateVideoMode(false));
        ImageRepository.setActiveFileId(targetItem.id);
        store.dispatch(updateImageData(imagesData));
        store.dispatch(selectAllImages(false));
        store.dispatch(updateActiveImageIndex(imagesData.length ? 0 : null));
    }

    private static updateProjectName(targetItem: QueueItem): void {
        const sourceName = targetItem.type === QueueItemType.FOLDER
            ? targetItem.name : targetItem.name.replace(/\.[^.]+$/, '');
        const projectName = sourceName.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 128);
        if (projectName) {
            store.dispatch(updateProjectData({...store.getState().general.projectData, name: projectName}));
        }
    }

    public static async switchToQueueItem(
        targetItem: QueueItem,
        currentImagesData: ImageData[]
    ): Promise<void> {
        const generation = ++QueueActions.switchGeneration;
        QueueActions.activeSwitch?.task.cancel();

        // P0 Task Manager 行：队列文件切换属于"基础数据加载"。
        const tmTexts = LanguageConfig[store.getState().general.language].taskManager;
        const task = TaskTracker.startTask({
            type: TaskType.QUEUE_LOAD,
            priority: 'P0',
            title: tmTexts.types.queueLoad,
            subtitle: targetItem.name,
            cancellable: false,
            autoRemoveAfterMs: 0,
        });
        QueueActions.activeSwitch = {generation, task};

        try {
            // Slow video resources are prepared without touching the current editor.
            // The generation check makes the latest requested switch the sole committer.
            const cachedSnapshot = ImageRepository.getActiveFileId() === targetItem.id && currentImagesData.length > 0
                ? currentImagesData
                : ImageRepository.getFileCacheSnapshot(targetItem.id);
            const prepared: PreparedQueueSwitch = targetItem.type === QueueItemType.VIDEO
                ? {kind: 'video', video: await QueueActions.prepareVideoSwitch(targetItem, cachedSnapshot)}
                : QueueActions.prepareNonVideoSwitch(targetItem, cachedSnapshot);
            if (generation !== QueueActions.switchGeneration) return;

            const currentFileId = ImageRepository.getActiveFileId();
            if (currentFileId) {
                const commitState = store.getState();
                const imagesToSave = commitState.queue.activeQueueItemId === currentFileId
                    ? commitState.labels.imagesData
                    : currentImagesData;
                if (imagesToSave.length > 0 || commitState.queue.activeQueueItemId === currentFileId) {
                    ImageRepository.saveFileCache(currentFileId, imagesToSave);
                }
            }

            // No await is allowed inside this commit block: the old editor remains
            // intact until every resource needed by the new target is ready.
            const wasRestoring = RestoreFlag.get();
            RestoreFlag.set(true);
            if (store.getState().queue.activeQueueItemId !== targetItem.id) UndoStack.clear();
            try {
                ImageRepository.clearCurrentDisplay();
                store.dispatch(updateImageData([]));
                store.dispatch(updateActiveImageIndex(0));
                store.dispatch(setActiveQueueItem(targetItem.id));
                store.dispatch(updateQueueItem(targetItem.id, {status: QueueItemStatus.PROCESSING}));

                const cachedData = ImageRepository.restoreFileCache(targetItem.id);
                if (prepared.kind === 'video') {
                    QueueActions.commitVideoSwitch(prepared.video, cachedData);
                } else {
                    QueueActions.switchToNonVideo(targetItem, cachedData || prepared.images);
                }
            } finally {
                RestoreFlag.set(wasRestoring);
            }

            QueueActions.updateProjectName(targetItem);

            store.dispatch(updateQueueItem(targetItem.id, { status: QueueItemStatus.COMPLETED }));
            task.complete();
        } catch (error) {
            if (generation !== QueueActions.switchGeneration) return;
            store.dispatch(updateQueueItem(targetItem.id, {
                status: QueueItemStatus.ERROR,
                error: error instanceof Error ? error.message : '加载失败'
            }));
            task.fail(error);
        } finally {
            if (QueueActions.activeSwitch?.generation === generation) {
                QueueActions.activeSwitch = undefined;
            }
        }
    }
}
