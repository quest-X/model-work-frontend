import React, {useEffect, useRef, useState} from 'react';
import {Language, LanguageConfig} from '../../../../data/LanguageConfig';
import {getQueueDisplayName} from '../../../../utils/QueueDisplayNameUtil';
import {
    AnnotatedProjectHistoryEntry,
    IndexedDBManager,
} from '../../../../utils/IndexedDBManager';
import {AutoSaveService} from '../../../../services/AutoSaveService';
import {ProjectRestoreService} from '../../../../services/ProjectRestoreService';
import {ContextManager} from '../../../../logic/hotkey/ContextManager';
import {ContextType} from '../../../../data/enums/ContextType';
import {isDemoMode} from '../../../../demo/DemoMode';
import {demoHistoryExamples, getDemoExampleName, getDemoExampleThumbnail, openDemoExample} from '../../../../demo/DemoExamples';
import {ImageRepository} from '../../../../logic/imageRepository/ImageRepository';
import {ImageData} from '../../../../store/labels/types';
import {QueueItem, QueueItemType} from '../../../../store/queue/types';
import {TaskEditTime} from '../TaskEditTime';
import {TaskCardDetails} from '../TaskCardDetails';
import './HistoryTasks.scss';

interface Props {
    language: Language;
    embedded?: boolean;
    activeQueueItemId?: string | null;
    queueItems?: Pick<QueueItem, 'id' | 'lastEditedAt'>[];
    imagesData?: ImageData[];
    onImageExampleOpened?: () => void;
}

const HistoryThumbnail: React.FC<{task: AnnotatedProjectHistoryEntry; name: string; zh: boolean}> =
    ({task, name, zh}) => {
        const [firstImageUrl, setFirstImageUrl] = useState<string>();
        useEffect(() => {
            if (task.thumbnail || !task.firstImageFileData) return undefined;
            const blob = task.firstImageFileData instanceof File
                ? task.firstImageFileData
                : new Blob([task.firstImageFileData], {type: task.firstImageFileType || 'image/jpeg'});
            const url = URL.createObjectURL(blob);
            setFirstImageUrl(url);
            return () => URL.revokeObjectURL(url);
        }, [task.thumbnail, task.firstImageFileData, task.firstImageFileType]);
        const preview = task.thumbnail || firstImageUrl;
        return <span className='HistoryTasks__thumbnail'>
            <img src={preview || (task.isVideoProject ? '/ico/pictures.png' : '/ico/camera.png')}
                alt={preview ? (zh ? `${name} 首张预览` : `${name} first image`) : ''}
                loading='lazy' decoding='async'/>
        </span>;
    };

const formatTaskType = (isVideoProject: boolean, zh: boolean): string =>
    zh ? (isVideoProject ? '视频' : '图像') : (isVideoProject ? 'Video' : 'Images');

const formatTaskProgress = (task: Pick<AnnotatedProjectHistoryEntry,
    'isVideoProject' | 'labelCount' | 'imageCount' | 'queueDisplay'>, zh: boolean): string => {
    const activeCount = task.queueDisplay?.type === QueueItemType.FOLDER
        ? task.queueDisplay.fileCount
        : task.queueDisplay?.type === QueueItemType.VIDEO
            ? task.queueDisplay.totalFrames : undefined;
    if (activeCount !== undefined && task.imageCount > activeCount) {
        return zh
            ? `全队列 · 已标注 ${task.labelCount}/${task.imageCount} 项`
            : `Full queue · ${task.labelCount}/${task.imageCount} items annotated`;
    }
    const unit = zh ? (task.isVideoProject ? '帧' : '张') : (task.isVideoProject ? 'frames' : 'images');
    return `${formatTaskType(task.isVideoProject, zh)} · ${task.labelCount}/${task.imageCount} ${unit}, ${zh ? '已标注' : 'annotated'}`;
};

const formatTaskTime = (date: Date, zh: boolean): string =>
    date.toLocaleString(zh ? 'zh-CN' : 'en-US', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });

const countAnnotatedImages = (images: ImageData[]): number => images.filter(image =>
    image.labelRects.length > 0 || image.labelPolygons.length > 0 ||
    image.labelPoints.length > 0 || image.labelLines.length > 0 || Boolean(image.depthEstimate)
).length;

// eslint-disable-next-line complexity
export const HistoryTasks: React.FC<Props> = ({language, embedded = false,
    activeQueueItemId = null, queueItems = [], imagesData = [], onImageExampleOpened}) => {
    const zh = language === Language.CHINESE;
    const [tasks, setTasks] = useState<AnnotatedProjectHistoryEntry[]>([]);
    const [loading, setLoading] = useState(!isDemoMode);
    const [error, setError] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [refresh, setRefresh] = useState(0);
    const [openingId, setOpeningId] = useState<string | null>(null);
    const [openedId, setOpenedId] = useState<string | null>(null);
    const historyRef = useRef<HTMLElement>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    useEffect(() => {
        if (!openingId) return undefined;
        const editor = historyRef.current?.closest('.EditorView');
        const wasInert = editor?.hasAttribute('inert');
        editor?.setAttribute('inert', '');
        ContextManager.switchCtx(ContextType.POPUP);
        return () => {
            if (!wasInert) editor?.removeAttribute('inert');
            ContextManager.restoreCtx();
        };
    }, [openingId]);

    useEffect(() => {
        if (isDemoMode) return undefined;
        let active = true;
        let inFlight = false;
        const updateHistory = async () => {
            if (!active || inFlight || document.visibilityState === 'hidden') return;
            inFlight = true;
            try {
                const entries = await IndexedDBManager.listAnnotatedProjects();
                if (active) {
                    setTasks(entries);
                    setLoadError(null);
                }
            } catch (cause) {
                if (active) setLoadError(cause instanceof Error ? cause.message : String(cause));
            } finally {
                inFlight = false;
                if (active) setLoading(false);
            }
        };
        void updateHistory();
        const timer = window.setInterval(updateHistory, 5000);
        window.addEventListener('focus', updateHistory);
        document.addEventListener('visibilitychange', updateHistory);
        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener('focus', updateHistory);
            document.removeEventListener('visibilitychange', updateHistory);
        };
    }, [refresh]);

    const saveCurrentTask = async () => {
        await AutoSaveService.ensureCurrentStateSaved();
        const savedAt = await IndexedDBManager.getWorkspaceSaveTime(IndexedDBManager.getWorkspaceId());
        if (savedAt === null) {
            throw new Error(zh ? '当前任务保存失败，请重试' : 'Could not save the current task; try again');
        }
    };

    const openTask = async (task: AnnotatedProjectHistoryEntry) => {
        if (openingId || deletingId) return;
        setOpeningId(task.workspaceId);
        setError(null);
        let suspended = false;
        try {
            await saveCurrentTask();
            AutoSaveService.suspend();
            suspended = true;
            await AutoSaveService.drain();
            const selected = await IndexedDBManager.getProjectMeta(task.workspaceId);
            if (!selected?.hasRecoverableProject) {
                throw new Error(zh ? '该历史任务已不可恢复，请稍后重试' : 'This task is no longer available; try again later');
            }
            const restored = await ProjectRestoreService.restoreProject(undefined, {
                replaceCurrent: true,
                beforeCommit: project => IndexedDBManager.activateWorkspace(task.workspaceId, project.lastModified),
            });
            if (!restored) throw new Error(zh ? '未找到可恢复的任务数据' : 'No recoverable task data was found');
            setOpenedId(task.workspaceId);
            const url = new URL(window.location.href);
            url.searchParams.delete('new_work');
            url.searchParams.delete('restore_workspace');
            url.searchParams.delete('auto_restore');
            window.history.replaceState(window.history.state, '', url);
        } catch (cause) {
            IndexedDBManager.cancelPendingRestore();
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            if (suspended) AutoSaveService.resume();
            setOpeningId(null);
        }
    };

    const openExample = async (sample: typeof demoHistoryExamples[number]) => {
        if (openingId || deletingId) return;
        setOpeningId(sample.id);
        setError(null);
        try {
            await saveCurrentTask();
            const opened = await openDemoExample(sample);
            if (opened && sample.kind === 'images') onImageExampleOpened?.();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setOpeningId(null);
        }
    };

    const deleteCurrentTask = async (task: AnnotatedProjectHistoryEntry) => {
        AutoSaveService.suspend();
        try {
            await AutoSaveService.drain();
            const revision = await IndexedDBManager.getWorkspaceSaveTime(task.workspaceId);
            if (revision === null || !await IndexedDBManager.deleteAnnotatedProject(
                task.workspaceId, revision, true,
            )) throw new Error(zh ? '删除当前任务失败，请重试' : 'Could not delete the current task; try again');
            const url = new URL(window.location.href);
            url.searchParams.delete('restore_workspace');
            url.searchParams.delete('auto_restore');
            url.searchParams.set('new_work', '1');
            window.history.replaceState(window.history.state, '', url);
            window.location.reload();
        } catch (cause) {
            AutoSaveService.resume();
            throw cause;
        }
    };

    const deleteTask = async (task: AnnotatedProjectHistoryEntry, name: string) => {
        if (isDemoMode || openingId || deletingId) return;
        const isCurrent = task.workspaceId === IndexedDBManager.getWorkspaceId();
        if (!window.confirm(zh
            ? isCurrent ? `确定删除当前任务“${name}”并清空编辑区？此操作无法撤销。` :
                `确定删除历史任务“${name}”？此操作无法撤销。`
            : isCurrent ? `Delete the current task “${name}” and clear the editor? This cannot be undone.` :
                `Delete task “${name}”? This cannot be undone.`)) return;
        setDeletingId(task.workspaceId);
        setError(null);
        try {
            if (isCurrent) {
                await deleteCurrentTask(task);
                return;
            }
            await saveCurrentTask();
            if (!await IndexedDBManager.deleteAnnotatedProject(task.workspaceId, task.lastModified)) {
                throw new Error(zh ? '删除失败，任务可能已更新；请稍后重试' :
                    'Could not delete this task; try again shortly');
            }
            setRefresh(value => value + 1);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setDeletingId(null);
        }
    };

    const displayedError = error || loadError;
    const texts = LanguageConfig[language];
    const title = isDemoMode ? texts.builtInExamples : texts.taskHistory;
    return <section ref={historyRef} className='HistoryTasks' aria-label={title}>
        {!embedded && <div className='HistoryTasks__header'>
            <strong>{title}</strong>
        </div>}
        {loading && <p className='HistoryTasks__state' role='status'>{zh ? '正在读取历史任务…' : 'Loading tasks…'}</p>}
        {displayedError && <p className='HistoryTasks__state HistoryTasks__error' role='alert'>{displayedError}</p>}
        {!loading && !displayedError && tasks.length === 0 && !isDemoMode &&
            <p className='HistoryTasks__state'>{zh ? '还没有已保存的标注任务' : 'No saved annotation tasks yet'}</p>}
        {!loading && (tasks.length > 0 || isDemoMode) && <div
            className={isDemoMode ? 'HistoryTasks__list queue-list-scroll' : 'HistoryTasks__list'}>
            {!isDemoMode && tasks.map(task => {
                const name = task.projectName?.trim() || (zh ? '未命名任务' : 'Unnamed task');
                const displayName = task.queueDisplay
                    ? getQueueDisplayName(task.queueDisplay, LanguageConfig[language]) : name;
                const time = formatTaskTime(new Date(task.lastModified), zh);
                return <div className='HistoryTasks__row' key={task.workspaceId}>
                    <button className={`HistoryTasks__item${openedId === task.workspaceId ? ' is-active' : ''}`} type='button'
                        aria-pressed={openedId === task.workspaceId}
                        aria-busy={openingId === task.workspaceId}
                        disabled={openingId !== null || deletingId !== null}
                        onClick={() => void openTask(task)}
                        title={zh ? '在当前页面打开此任务' : 'Open this task here'}>
                        <HistoryThumbnail task={task} name={displayName} zh={zh}/>
                        <span className='HistoryTasks__copy'>
                            <span className='HistoryTasks__name'>{displayName}</span>
                            <span className='HistoryTasks__detail'>
                                {formatTaskProgress(task, zh)}
                            </span>
                            <span className='HistoryTasks__time'>
                                <time dateTime={new Date(task.lastModified).toISOString()}>{time}</time>
                            </span>
                        </span>
                    </button>
                    {!isDemoMode && <button className='HistoryTasks__delete' type='button'
                        disabled={openingId !== null || deletingId !== null}
                        onClick={() => void deleteTask(task, name)}
                        title={zh ? `删除历史任务 ${name}` : `Delete task ${name}`}
                        aria-label={zh ? `删除历史任务 ${name}` : `Delete task ${name}`}>×</button>}
                </div>;
            })}
            {isDemoMode && <>
                {demoHistoryExamples.map((sample, index) => {
                    const isVideo = sample.kind === 'video';
                    const type = isVideo ? QueueItemType.VIDEO : QueueItemType.FOLDER;
                    const name = getQueueDisplayName({
                        name: getDemoExampleName(sample.id, zh) || sample.name,
                        type, fileCount: sample.files.length,
                        totalFrames: sample.metadata?.totalFrames, fps: sample.metadata?.fps,
                    }, LanguageConfig[language]);
                    const thumbnail = getDemoExampleThumbnail(sample.id);
                    const lastEditedAt = queueItems.find(item => item.id === sample.id)?.lastEditedAt;
                    const annotations = activeQueueItemId === sample.id
                        ? imagesData : ImageRepository.getFileCacheSnapshot(sample.id);
                    const progress = formatTaskProgress({
                        isVideoProject: isVideo,
                        imageCount: isVideo ? sample.metadata?.totalFrames || 0 : sample.files.length,
                        labelCount: countAnnotatedImages(annotations || []),
                    }, zh);
                    const isActive = activeQueueItemId === sample.id;
                    return <button className={`queue-item-card${isActive ? ' active' : ''}`} type='button' key={sample.id}
                        disabled={openingId !== null || deletingId !== null}
                        aria-pressed={isActive}
                        aria-busy={openingId === sample.id}
                        onClick={() => void openExample(sample)}
                        title={zh ? '载入当前队列' : 'Load into current queue'}>
                        <TaskCardDetails name={`${index + 1}. ${name}`} type={type} thumbnail={thumbnail} statusTitle={progress}
                            status={<TaskEditTime lastEditedAt={lastEditedAt} language={language}/>}/>
                    </button>;
                })}
            </>}
        </div>}
    </section>;
};

export default HistoryTasks;
