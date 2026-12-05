import {store} from '../index';
import {LocalStorageManager} from '../utils/LocalStorageManager';
import {
    getStoredFileByteLength,
    IndexedDBManager,
    StoredExtractionMetadata,
    StoredImageData,
    StoredProjectData,
    StoredQueueAnnotationFrame,
    StoredVideoPlaybackMode,
    StoredVideoRecoveryData,
} from '../utils/IndexedDBManager';
import {
    updateImageDragModeStatus,
    updateLanguage,
    updateProjectData,
    updateSmartAnnotationActiveStatus,
    updateZoom,
} from '../store/general/actionCreators';
import {
    updateActiveImageIndex,
    updateActiveLabelType,
    updateActiveLabelViewType,
    updateImageData,
    selectAllImages,
    updateLabelNames,
} from '../store/labels/actionCreators';
import {updateSegmentationResults} from '../store/ai/actionCreators';
import {
    addVideoData,
    updateVideoCurrentFrame,
    updateVideoMode,
} from '../store/video/actionCreators';
import {addQueueItems, setActiveQueueItem} from '../store/queue/actionCreators';
import {
    QueueItem,
    QueueItemStatus,
    QueueItemType,
} from '../store/queue/types';
import {VideoData} from '../store/video/types';
import {ImageData} from '../store/labels/types';
import {ImageRepository} from '../logic/imageRepository/ImageRepository';
import {LabelType} from '../data/enums/LabelType';
import {EditorModel} from '../staticModels/EditorModel';
import {FrameExtractorService} from './FrameExtractorService';
import {Action} from '../store/Actions';
import {RestoreFlag, UndoStack} from '../logic/undo/UndoStack';
import {TaskType} from '../store/tasks/types';
import {isDemoMode} from '../demo/DemoMode';
import {MNIST160_EXAMPLE_ID, mnistLabelNames} from '../demo/DemoInferenceCatalog';

type StoredVideoRecoveryWithLease = StoredVideoRecoveryData & {
    /** Legacy/runtime fallback only. A fresh source or dataset session wins. */
    sessionId?: string;
};

type PreparedVideo = {
    queueItem: QueueItem;
    queueItems: QueueItem[];
    metadata: StoredExtractionMetadata;
    sourceFile: File;
    sessionId?: string;
    preExtractedFrames?: File[];
};

const videoFilePattern = /\.(mp4|webm|mov|avi|mkv|m4v|ogg)$/i;

function restoreDatasetLabels(project: StoredProjectData, items: QueueItem[],
    activeId: string | null, activeImages: ImageData[]) {
    const shared = project.labelNames ?? [];
    const snapshots = new Map(project.queueAnnotationSnapshots?.map(snapshot => [snapshot.queueItemId, snapshot.frames]));
    const queueItems = items.map(item => {
        if (item.labelNames) return item;
        const frames = (item.id === activeId ? activeImages : snapshots.get(item.id)) ?? [];
        const usedIds = new Set<string>();
        for (const frame of frames) {
            for (const id of frame.labelNameIds ?? []) usedIds.add(id);
            for (const annotation of [...(frame.labelRects ?? []), ...(frame.labelPoints ?? []),
                ...(frame.labelLines ?? []), ...(frame.labelPolygons ?? [])]) {
                if (annotation.labelId) usedIds.add(annotation.labelId);
            }
        }
        const group = items.length === 1 && item.id !== MNIST160_EXAMPLE_ID
            ? shared : shared.filter(label => usedIds.has(label.id));
        const digits = item.id === MNIST160_EXAMPLE_ID ? mnistLabelNames(shared) : [];
        return {...item, labelNames: [...digits, ...group.filter(label => !digits.includes(label))]};
    });
    const assigned = new Set(queueItems.flatMap(item => item.labelNames.map(label => label.id)));
    // Old shared names without a known owner stay in the recovery record.
    const legacy = items.some(item => !item.labelNames) ? shared.filter(label => !assigned.has(label.id)) : [];
    return {
        queueItems,
        activeLabels: queueItems.find(item => item.id === activeId)?.labelNames ?? shared,
        legacyLabels: [...new Map([...(project.legacyLabelNames ?? []), ...legacy]
            .map(label => [label.id, label])).values()],
    };
}

export class ProjectRestoreService {

    public static async checkForStoredData(workspaceId?: string): Promise<{
        hasSettings: boolean;
        hasProject: boolean;
        lastSaved: number;
        projectName?: string;
        imageCount?: number;
        validImageCount?: number;
        labelCount?: number;
        isVideoProject?: boolean;
    }> {
        const hasSettings = LocalStorageManager.hasStoredSettings();
        const localLastSaved = LocalStorageManager.getLastSavedTime();
        const meta = await IndexedDBManager.getProjectMeta(workspaceId);
        const projectName = meta?.projectName
            || (hasSettings ? LocalStorageManager.getSettings().projectName : undefined);
        const hasProject = meta !== null && (
            meta.hasRecoverableProject ?? meta.validImageCount > 0
        );

        return {
            hasSettings,
            hasProject,
            // The committed IndexedDB timestamp is authoritative for project data.
            lastSaved: hasProject ? (meta?.lastModified || 0) : localLastSaved,
            projectName,
            imageCount: meta?.imageCount,
            validImageCount: meta?.validImageCount,
            labelCount: meta?.labelCount,
            isVideoProject: meta?.isVideoProject,
        };
    }

    public static async restoreSettings(): Promise<boolean> {
        try {
            const settings = LocalStorageManager.getSettings();
            if (settings.lastSaved === 0) return false;

            store.dispatch(updateLanguage(settings.language));
            if (settings.projectName?.trim()) {
                store.dispatch(updateProjectData({
                    ...store.getState().general.projectData,
                    name: settings.projectName,
                }));
            }
            store.dispatch(updateZoom(settings.zoom));
            // 工具是临时交互状态；恢复项目内容时从可编辑的十字点工具开始。
            store.dispatch(updateImageDragModeStatus(false));
            store.dispatch(updateSmartAnnotationActiveStatus(false));
            store.dispatch(updateActiveImageIndex(settings.currentImageIndex));
            store.dispatch(updateActiveLabelType(LabelType.ALL));
            store.dispatch(updateActiveLabelViewType(LabelType.ALL));
            return true;
        } catch (error) {
            console.error('恢复设置失败:', error);
            return false;
        }
    }

    // Recovery deliberately keeps validation and the final Redux commit in one
    // orchestration boundary so no partially rebuilt project becomes visible.
    // eslint-disable-next-line complexity
    public static async restoreProject(onProgress?: (msg: string) => void, options: {
        replaceCurrent?: boolean;
        beforeCommit?: (project: StoredProjectData) => Promise<void>;
    } = {}): Promise<boolean> {
        const wasRestoring = RestoreFlag.get();
        try {
            if (options.replaceCurrent) {
                const state = store.getState();
                const writers = [TaskType.QUEUE_LOAD, TaskType.FRAME_EXTRACTION, TaskType.BATCH_DETECT,
                    TaskType.BATCH_SEGMENT, TaskType.TRACKING];
                if (state.ai.isFullImageInferenceInProgress || EditorModel.pendingPrompts.length > 0 ||
                    state.tasks.tasks.some(task => task.status === 'running' && writers.includes(task.type))) {
                    throw new Error('当前任务仍在加载、标注或同步，请完成后再切换历史任务');
                }
            }
            const storedProject = await IndexedDBManager.loadProject();
            if (!storedProject) return false;

            const queueItems = storedProject.queueItems || [];
            const activeQueueItem = queueItems.find(item => item.id === storedProject.activeQueueItemId)
                || queueItems.find(item => item.id === storedProject.videoRecovery?.sourceQueueItemId)
                || queueItems[0];
            const projectName = storedProject.projectName || activeQueueItem?.name;
            const isVideoProject = this.isVideoProject(storedProject, activeQueueItem);
            const activeSnapshot = storedProject.queueAnnotationSnapshots?.find(
                snapshot => snapshot.queueItemId === activeQueueItem?.id,
            );

            onProgress?.('正在校验恢复数据...');
            let restoredImages = this.buildRestoredImages(
                storedProject,
                isVideoProject,
                activeQueueItem?.id,
            );
            if (restoredImages.length === 0 && activeQueueItem) {
                if (activeSnapshot) {
                    restoredImages = this.restoreQueueSnapshot(activeQueueItem, activeSnapshot.frames);
                }
            }
            if (restoredImages.length === 0 && isVideoProject) {
                const metadata = this.metadataFor(storedProject, activeQueueItem, 0);
                if (metadata.totalFrames > 0) {
                    const queueId = activeQueueItem?.id
                        || storedProject.videoRecovery?.sourceQueueItemId
                        || 'restored-video';
                    restoredImages = this.reconcileVideoTimeline([], metadata.totalFrames, queueId);
                }
            }
            if (restoredImages.length === 0 && activeQueueItem && (isVideoProject || activeSnapshot?.frames.length !== 0)) {
                throw new Error(isVideoProject ? '视频时间轴数据为空' : '没有可恢复的图像文件');
            }

            // Reconnect/validate the video before mutating Redux. A failed backend
            // lease must leave the currently committed recovery record untouched.
            const preparedVideo = isVideoProject
                ? await this.prepareVideo(storedProject, queueItems, activeQueueItem, restoredImages, onProgress)
                : null;
            if (preparedVideo) {
                restoredImages = this.reconcileVideoTimeline(
                    restoredImages,
                    preparedVideo.metadata.totalFrames,
                    preparedVideo.queueItem.id,
                );
            }

            await options.beforeCommit?.(storedProject);
            if (options.replaceCurrent) {
                RestoreFlag.set(true);
                UndoStack.clear();
                ImageRepository.clearAllCache();
                EditorModel.image = null;
                EditorModel.videoFrameImage = null;
                EditorModel.videoFrameCanvas = null;
                EditorModel.playbackImageData = null;
                EditorModel.latestImagesData = null;
                EditorModel.videoSessionId = '';
                EditorModel.videoFrameFiles = [];
                EditorModel.preloadedImageCache = new Map();
                store.dispatch({type: Action.RESET_ANNOTATION_PROJECT});
            }
            onProgress?.('正在恢复标签与队列...');
            const sourceQueueItems = preparedVideo?.queueItems || queueItems;
            const activeQueueId = preparedVideo?.queueItem.id || activeQueueItem?.id || null;
            const {queueItems: restoredQueueItems, activeLabels, legacyLabels} =
                restoreDatasetLabels(storedProject, sourceQueueItems, activeQueueId, restoredImages);
            if (restoredQueueItems.length > 0) {
                store.dispatch(addQueueItems(restoredQueueItems));
            }
            this.restoreInactiveQueueCaches(storedProject, restoredQueueItems, activeQueueId);

            if (storedProject.segmentationResults?.length > 0) {
                store.dispatch(updateSegmentationResults(storedProject.segmentationResults));
            }
            if (storedProject.imageSegmentationResults) {
                Object.entries(storedProject.imageSegmentationResults).forEach(([imageId, results]) => {
                    store.dispatch(updateSegmentationResults(results, imageId));
                });
            }

            const validIndex = Math.max(
                0,
                Math.min(storedProject.currentImageIndex || 0, restoredImages.length - 1),
            );

            if (preparedVideo) {
                onProgress?.('正在恢复视频时间轴...');
                this.commitVideoRestore(preparedVideo, restoredImages, validIndex);
            } else {
                store.dispatch(updateVideoMode(false));
                store.dispatch(updateImageData(restoredImages));
                store.dispatch(selectAllImages(false));
                store.dispatch(updateActiveImageIndex(restoredImages.length ? validIndex : null));
                store.dispatch(setActiveQueueItem(activeQueueId));
                ImageRepository.setActiveFileId(activeQueueId);
                if (activeQueueId) ImageRepository.saveFileCache(activeQueueId, restoredImages);
            }
            store.dispatch(updateLabelNames(activeLabels, legacyLabels));

            if (projectName) {
                store.dispatch(updateProjectData({
                    ...store.getState().general.projectData,
                    name: projectName,
                }));
            }

            onProgress?.('恢复完成');
            return true;
        } catch (error) {
            console.error('恢复项目失败:', error);
            throw error instanceof Error ? error : new Error('恢复项目失败');
        } finally {
            RestoreFlag.set(wasRestoring);
        }
    }

    private static isVideoProject(
        project: StoredProjectData,
        activeQueueItem?: QueueItem,
    ): boolean {
        const firstImage = project.images[0];
        return Boolean(
            project.videoRecovery
            || project.isVideoProject
            || activeQueueItem?.type === QueueItemType.VIDEO
            || firstImage?.fileType?.startsWith('video/')
            || videoFilePattern.test(firstImage?.fileName || ''),
        );
    }

    private static storedFrameIndex(image: StoredImageData, arrayIndex: number): number {
        if (Number.isInteger(image.frameIndex) && (image.frameIndex as number) >= 0) {
            return image.frameIndex as number;
        }
        const filenameIndex = /frame[_-]?(\d+)/i.exec(image.fileName || '');
        return filenameIndex ? Number(filenameIndex[1]) : arrayIndex;
    }

    private static storedFileToFile(
        storedImage: StoredImageData,
        frameIndex: number,
        videoPlaceholder: boolean,
    ): File {
        const fileName = videoPlaceholder
            ? `frame_${String(frameIndex).padStart(6, '0')}.jpg`
            : storedImage.fileName;
        const fileType = videoPlaceholder ? 'image/jpeg' : (storedImage.fileType || '');
        if (storedImage.fileData instanceof File && !videoPlaceholder) {
            return storedImage.fileData;
        }
        return new File([storedImage.fileData], fileName, {type: fileType});
    }

    private static imageFromStored(
        storedImage: StoredImageData,
        frameIndex: number,
        isVideo: boolean,
    ): ImageData {
        const isPlaceholder = isVideo && (
            storedImage.isPlaceholder === true
            || getStoredFileByteLength(storedImage.fileData) === 0
        );
        return {
            id: storedImage.id,
            fileData: this.storedFileToFile(storedImage, frameIndex, isPlaceholder),
            loadStatus: false,
            labelRects: storedImage.labelRects || [],
            labelPoints: storedImage.labelPoints || [],
            labelLines: storedImage.labelLines || [],
            labelPolygons: storedImage.labelPolygons || [],
            labelNameIds: storedImage.labelNameIds || [],
            isDeletedFrame: storedImage.isDeletedFrame,
            depthEstimate: storedImage.depthEstimate,
            digitClassification: storedImage.digitClassification,
            isVisitedByRoboflowAPI: false,
        };
    }

    private static buildRestoredImages(
        project: StoredProjectData,
        isVideo: boolean,
        activeQueueItemId?: string,
    ): ImageData[] {
        if (!isVideo) {
            return project.images
                .filter(image => getStoredFileByteLength(image.fileData) > 0)
                .map((image, index) => this.imageFromStored(image, index, false));
        }

        const indexedImages = new Map<number, StoredImageData>();
        project.images.forEach((image, arrayIndex) => {
            indexedImages.set(this.storedFrameIndex(image, arrayIndex), image);
        });
        const maxStoredIndex = Math.max(-1, ...Array.from(indexedImages.keys()));
        const expectedFrames = project.videoRecovery?.metadata.totalFrames
            || project.extractionMetadata?.totalFrames
            || maxStoredIndex + 1;
        const totalFrames = Math.max(expectedFrames, maxStoredIndex + 1, project.images.length);
        const idPrefix = activeQueueItemId || project.videoRecovery?.sourceQueueItemId || 'restored-video';

        return Array.from({length: totalFrames}, (_, frameIndex) => {
            const storedImage = indexedImages.get(frameIndex);
            if (storedImage) return this.imageFromStored(storedImage, frameIndex, true);
            return {
                id: `${idPrefix}-frame-${frameIndex}`,
                fileData: new File([], `frame_${String(frameIndex).padStart(6, '0')}.jpg`, {
                    type: 'image/jpeg',
                }),
                loadStatus: false,
                labelRects: [],
                labelPoints: [],
                labelLines: [],
                labelPolygons: [],
                labelNameIds: [],
                isVisitedByRoboflowAPI: false,
            };
        });
    }

    private static metadataFor(
        project: StoredProjectData,
        activeQueueItem: QueueItem | undefined,
        imageCount: number,
    ): StoredExtractionMetadata {
        const stored = project.videoRecovery?.metadata
            || project.extractionMetadata
            || activeQueueItem?.extractionMetadata;
        const fps = stored?.fps && stored.fps > 0 ? stored.fps : 30;
        const totalFrames = Math.max(stored?.totalFrames || 0, imageCount);
        return {
            fps,
            duration: stored?.duration || (totalFrames / fps),
            totalFrames,
            width: stored?.width || 0,
            height: stored?.height || 0,
        };
    }

    private static annotationFrameToImage(
        frame: StoredQueueAnnotationFrame,
        fileData: File,
    ): ImageData {
        return {
            id: frame.id,
            fileData,
            loadStatus: false,
            labelRects: frame.labelRects || [],
            labelPoints: frame.labelPoints || [],
            labelLines: frame.labelLines || [],
            labelPolygons: frame.labelPolygons || [],
            labelNameIds: frame.labelNameIds || [],
            isDeletedFrame: frame.isDeletedFrame,
            depthEstimate: frame.depthEstimate,
            digitClassification: frame.digitClassification,
            isVisitedByRoboflowAPI: false,
        };
    }

    private static reconcileVideoTimeline(
        images: ImageData[],
        totalFrames: number,
        queueItemId: string,
    ): ImageData[] {
        if (totalFrames <= 0) throw new Error('重新连接的视频没有可用帧');
        if (images.length === totalFrames) return images;

        const truncated = images.slice(totalFrames);
        if (truncated.some(image =>
            (image.labelRects?.length || 0) > 0 ||
            (image.labelPoints?.length || 0) > 0 ||
            (image.labelLines?.length || 0) > 0 ||
            (image.labelPolygons?.length || 0) > 0
        )) {
            throw new Error(
                `视频帧数已变化（快照 ${images.length} 帧，当前 ${totalFrames} 帧），为防止标注错位已停止恢复`,
            );
        }

        return Array.from({length: totalFrames}, (_, frameIndex) => images[frameIndex] || {
            id: `${queueItemId}-frame-${frameIndex}`,
            fileData: new File([], `frame_${String(frameIndex).padStart(6, '0')}.jpg`, {
                type: 'image/jpeg',
            }),
            loadStatus: false,
            labelRects: [],
            labelPoints: [],
            labelLines: [],
            labelPolygons: [],
            labelNameIds: [],
            isVisitedByRoboflowAPI: false,
        });
    }

    private static sourceFilesForQueueItem(item: QueueItem): File[] {
        if (item.type === QueueItemType.FOLDER) return item.files || [];
        return item.file ? [item.file] : [];
    }

    private static restoreQueueSnapshot(
        item: QueueItem,
        frames: StoredQueueAnnotationFrame[],
    ): ImageData[] {
        const sortedFrames = [...frames].sort((left, right) => left.frameIndex - right.frameIndex);
        if (item.type === QueueItemType.VIDEO) {
            const framesByIndex = new Map(sortedFrames.map(frame => [frame.frameIndex, frame]));
            const maxSnapshotIndex = Math.max(-1, ...Array.from(framesByIndex.keys()));
            const totalFrames = Math.max(
                item.extractionMetadata?.totalFrames || 0,
                maxSnapshotIndex + 1,
            );
            return Array.from({length: totalFrames}, (_, frameIndex) => {
                const frame = framesByIndex.get(frameIndex);
                const placeholder = new File(
                    [],
                    frame?.fileName || `frame_${String(frameIndex).padStart(6, '0')}.jpg`,
                    {type: frame?.fileType || 'image/jpeg'},
                );
                if (frame) return this.annotationFrameToImage(frame, placeholder);
                return {
                    id: `${item.id}-frame-${frameIndex}`,
                    fileData: placeholder,
                    loadStatus: false,
                    labelRects: [],
                    labelPoints: [],
                    labelLines: [],
                    labelPolygons: [],
                    labelNameIds: [],
                    isVisitedByRoboflowAPI: false,
                };
            });
        }

        const sourceFiles = this.sourceFilesForQueueItem(item);
        return sortedFrames.flatMap((frame, index) => {
            const sourceFile = sourceFiles.find(file => file.name === frame.fileName)
                || sourceFiles[frame.frameIndex]
                || sourceFiles[index];
            return sourceFile ? [this.annotationFrameToImage(frame, sourceFile)] : [];
        });
    }

    private static restoreInactiveQueueCaches(
        project: StoredProjectData,
        queueItems: QueueItem[],
        activeQueueItemId: string | null,
    ): void {
        const queueById = new Map(queueItems.map(item => [item.id, item]));
        (project.queueAnnotationSnapshots || []).forEach(snapshot => {
            if (snapshot.queueItemId === activeQueueItemId) return;
            const item = queueById.get(snapshot.queueItemId);
            if (!item) return;
            const restored = this.restoreQueueSnapshot(item, snapshot.frames || []);
            if (restored.length > 0 || snapshot.frames?.length === 0) {
                ImageRepository.saveFileCache(item.id, restored);
            }
        });
    }

    private static isUsableVideoFile(file: File | undefined): file is File {
        return Boolean(file && file.size > 0 && (
            file.type.startsWith('video/') || videoFilePattern.test(file.name)
        ));
    }

    private static async validateSession(sessionId: string, frameIndex: number): Promise<void> {
        const frames = await FrameExtractorService.fetchFrameRange(sessionId, frameIndex, 1);
        if (frames.length === 0) throw new Error('视频会话没有返回帧');
    }

    // The ordered fallback chain (dataset -> source file -> old lease) is kept
    // explicit because each branch has different durability guarantees.
    // eslint-disable-next-line complexity
    private static async prepareVideo(
        project: StoredProjectData,
        queueItems: QueueItem[],
        activeQueueItem: QueueItem | undefined,
        restoredImages: ImageData[],
        onProgress?: (msg: string) => void,
    ): Promise<PreparedVideo> {
        const recovery = project.videoRecovery as StoredVideoRecoveryWithLease | undefined;
        const metadata = this.metadataFor(project, activeQueueItem, restoredImages.length);
        const recoverySource = recovery?.sourceFile;
        const queueSource = activeQueueItem?.file;
        let sourceFile: File | undefined;
        if (this.isUsableVideoFile(recoverySource)) {
            sourceFile = recoverySource;
        } else if (this.isUsableVideoFile(queueSource)) {
            sourceFile = queueSource;
        }
        const allFramesHavePixels = restoredImages.length >= metadata.totalFrames
            && restoredImages.slice(0, metadata.totalFrames).every(image => image.fileData.size > 0);
        let mode: StoredVideoPlaybackMode = recovery?.mode
            || (allFramesHavePixels ? 'pre-extracted' : sourceFile ? 'raw' : 'on-demand');
        let runtimeMetadata = metadata;
        let sessionId: string | undefined;
        let preExtractedFrames: File[] | undefined;
        let reconnectError: unknown;

        if (mode === 'pre-extracted' && allFramesHavePixels) {
            preExtractedFrames = restoredImages.slice(0, metadata.totalFrames).map(image => image.fileData);
        } else {
            // An incomplete pre-extracted cache is still recoverable from its source.
            if (mode === 'pre-extracted') mode = 'on-demand';

            if (isDemoMode && sourceFile) {
                mode = 'raw';
            } else if (!sessionId && sourceFile && mode !== 'raw') {
                onProgress?.('正在重新打开本地视频...');
                try {
                    const reopened = await FrameExtractorService.openSession(sourceFile);
                    sessionId = reopened.sessionId;
                    runtimeMetadata = {
                        fps: reopened.fps,
                        duration: reopened.duration,
                        totalFrames: reopened.totalFrames,
                        width: reopened.width,
                        height: reopened.height,
                    };
                    mode = 'on-demand';
                } catch (error) {
                    // The original File remains browser-playable even if FFmpeg is down.
                    console.warn('[ProjectRestore] 后端重连失败，回退浏览器视频播放:', error);
                    reconnectError = error;
                    mode = 'raw';
                }
            }

            const previousLease = recovery?.sessionId || activeQueueItem?.videoSessionId;
            if (!isDemoMode && !sessionId && !sourceFile && previousLease) {
                onProgress?.('正在验证原视频会话...');
                try {
                    await this.validateSession(previousLease, Math.min(
                        project.currentImageIndex || 0,
                        Math.max(0, runtimeMetadata.totalFrames - 1),
                    ));
                    sessionId = previousLease;
                    mode = 'on-demand';
                } catch (error) {
                    reconnectError = error;
                }
            }

            if (!sessionId && !sourceFile) {
                if (isDemoMode) throw new Error('视频源当前不可用，请重新选择原视频');
                const reason = reconnectError instanceof Error ? `：${reconnectError.message}` : '';
                throw new Error(`视频源当前不可用，请确认核心引擎在线后重试${reason}`);
            }
        }

        const queueId = activeQueueItem?.id
            || recovery?.sourceQueueItemId
            || `restored-video-${project.lastModified || Date.now()}`;
        const runtimeSource = sourceFile || new File([], activeQueueItem?.name || 'restored-video.mp4', {
            type: 'video/mp4',
        });
        const queueItem: QueueItem = {
            ...(activeQueueItem || {
                id: queueId,
                name: runtimeSource.name,
                type: QueueItemType.VIDEO,
                status: QueueItemStatus.COMPLETED,
                uploadedAt: project.lastModified || Date.now(),
            }),
            id: queueId,
            type: QueueItemType.VIDEO,
            file: runtimeSource,
            extractedFrames: preExtractedFrames,
            videoSessionId: sessionId,
            extractionMetadata: runtimeMetadata,
            status: QueueItemStatus.COMPLETED,
        };
        const restoredQueueItems = activeQueueItem
            ? queueItems.map(item => item.id === activeQueueItem.id ? queueItem : item)
            : [queueItem, ...queueItems];

        return {
            queueItem,
            queueItems: restoredQueueItems,
            metadata: runtimeMetadata,
            sourceFile: runtimeSource,
            sessionId,
            preExtractedFrames,
        };
    }

    private static commitVideoRestore(
        prepared: PreparedVideo,
        restoredImages: ImageData[],
        currentFrame: number,
    ): void {
        const {queueItem, metadata, sourceFile, sessionId, preExtractedFrames} = prepared;
        const safeFrame = Math.min(currentFrame, Math.max(0, metadata.totalFrames - 1));
        const videoData: VideoData = {
            id: queueItem.id,
            fileData: sourceFile,
            loadStatus: metadata.totalFrames > 0,
            duration: metadata.duration,
            fps: metadata.fps,
            totalFrames: metadata.totalFrames,
            videoSize: {width: metadata.width, height: metadata.height},
            currentFrame: safeFrame,
            currentTime: safeFrame / metadata.fps,
            isPlaying: false,
            frames: new Map(),
            preExtractedFrames,
            sessionId,
        };

        EditorModel.videoSessionId = sessionId || '';
        EditorModel.videoFrameFiles = preExtractedFrames ? [...preExtractedFrames] : [];
        EditorModel.preloadedImageCache = new Map();
        EditorModel.videoFrameImage = null;
        EditorModel.playbackImageData = null;
        ImageRepository.setActiveFileId(queueItem.id);
        ImageRepository.saveFileCache(queueItem.id, restoredImages);

        store.dispatch(setActiveQueueItem(queueItem.id));
        store.dispatch(updateImageData(restoredImages));
        store.dispatch(selectAllImages(false));
        window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {detail: null}));
        store.dispatch(updateVideoMode(true));
        store.dispatch(addVideoData(videoData));
        store.dispatch(updateActiveImageIndex(safeFrame));
        store.dispatch(updateVideoCurrentFrame(queueItem.id, safeFrame, safeFrame / metadata.fps));
    }

    public static async clearAllStoredData(): Promise<void> {
        const cleared = await IndexedDBManager.clearProject();
        if (!cleared) throw new Error('无法清除 IndexedDB 中的恢复数据');
        LocalStorageManager.clearSettings();
    }

    public static formatLastSavedTime(timestamp: number): string {
        if (timestamp === 0) return '从未保存';
        const date = new Date(timestamp);
        const diffMins = Math.floor((Date.now() - date.getTime()) / (1000 * 60));
        if (diffMins < 1) return '刚刚';
        if (diffMins < 60) return `${diffMins}分钟前`;
        if (diffMins < 1440) return `${Math.floor(diffMins / 60)}小时前`;
        return date.toLocaleString();
    }
}
