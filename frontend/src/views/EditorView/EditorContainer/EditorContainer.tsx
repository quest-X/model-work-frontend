import {useVideoInferenceFlow} from './useVideoInferenceFlow';
import React, {useState, useEffect, useCallback, useMemo, useRef} from 'react';
import {connect} from 'react-redux';
import {Direction} from '../../../data/enums/Direction';
import {ISize} from '../../../interfaces/ISize';
import {Settings} from '../../../settings/Settings';
import {AppState} from '../../../store';
import {ImageData} from '../../../store/labels/types';
import {selectAllImages} from '../../../store/labels/actionCreators';
import {VideoData} from '../../../store/video/types';
import ImagesList from '../SideNavigationBar/ImagesList/ImagesList';
import QueueList from '../SideNavigationBar/QueueList/QueueList';
import HistoryTasks from '../SideNavigationBar/HistoryTasks/HistoryTasks';
import LabelsToolkit from '../SideNavigationBar/LabelsToolkit/LabelsToolkit';
import {SideNavigationBar} from '../SideNavigationBar/SideNavigationBar';
import {VerticalEditorButton} from '../VerticalEditorButton/VerticalEditorButton';
import './EditorContainer.scss';
import {ContextManager} from '../../../logic/hotkey/ContextManager';
import {ContextType} from '../../../data/enums/ContextType';
import {GeneralSelector} from '../../../store/selectors/GeneralSelector';
import EditorTopNavigationBar from '../EditorTopNavigationBar/EditorTopNavigationBar';
import {ProjectType} from '../../../data/enums/ProjectType';
import {useDropzone, DropzoneOptions} from 'react-dropzone';
import {updateActivePopupType} from '../../../store/general/actionCreators';
import {addQueueItems, updateQueueItem} from '../../../store/queue/actionCreators';
import {QueueItem} from '../../../store/queue/types';
import {PopupWindowType} from '../../../data/enums/PopupWindowType';
import {sortBy} from 'lodash';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import InferenceResultsButton from '../InferenceResultsButton/InferenceResultsButton';
import InferenceResultsView, {InferencePreviewSelection, ResultImagePreview} from '../InferenceResultsView/InferenceResultsView';
import BatchStatisticsView from '../BatchStatisticsView/BatchStatisticsView';
import {AutoSaveService} from '../../../services/AutoSaveService';
import {BrowserTaskOutcome, createDepthPreview} from '../../../logic/actions/BrowserTaskActions';
import {store} from '../../../index';
import {submitNewNotification, deleteNotificationById} from '../../../store/notifications/actionCreators';
import {NotificationUtil} from '../../../utils/NotificationUtil';
import {TaskManagerButton} from '../TaskManager/TaskManagerButton';
import {TaskManagerPanel} from '../TaskManager/TaskManagerPanel';
import {EditorModel} from '../../../staticModels/EditorModel';
import {PendingImportFiles} from '../../../utils/PendingImportFiles';
import {isDemoMode} from '../../../demo/DemoMode';

import {EditorViewportContent} from './EditorViewportContent';
import {LabelActions} from '../../../logic/actions/LabelActions';
import {ImageActions} from '../../../logic/actions/ImageActions';
import {UndoActions} from '../../../logic/actions/UndoActions';

import {createDroppedMediaQueueItems, openNewQueueBatch, VideoImportProgress} from './EditorFileImport';
import {version as appVersion} from '../../../../package.json';

import {appEdition} from '../../../utils/AppEdition';
import {SidePanelOpenState, useAutoCollapseSidePanels} from './useAutoCollapseSidePanels';

type TaskView = 'queue' | 'history';
type LeftPanel = 'images' | TaskView;
type BrowserTaskPreview = {queueItemId: string | null; imageId: string;
    frameIndex: number; annotationClearRevision?: number; outcomes: BrowserTaskOutcome[]};

const visibleBrowserTaskOutcome = (
    preview: BrowserTaskPreview | null, queueItemId: string | null, frameIndex: number,
    imageId: string | undefined, isPlaying: boolean,
): BrowserTaskOutcome[] | null => preview && preview.queueItemId === queueItemId &&
    preview.frameIndex === frameIndex && preview.imageId === imageId && !isPlaying
    ? preview.outcomes : null;

interface IProps {
    windowSize: ISize;
    activeImageIndex: number;
    imagesData: ImageData[];
    activeContext: ContextType;
    projectType: ProjectType;
    language: Language;
    isVideoMode: boolean;
    inferenceInProgress: boolean;
    activeVideo: VideoData | null;
    queueItems: QueueItem[];
    activeQueueItemId: string | null;
    updateActivePopupTypeAction: (activePopupType: PopupWindowType) => void;
    addQueueItemsAction: (items: QueueItem[]) => void;
    updateQueueItemAction: (itemId: string, updates: Partial<QueueItem>) => void;
}

const EditorContainer: React.FC<IProps> = (
    {
        windowSize,
        activeImageIndex,
        imagesData,
        activeContext,
        projectType,
        language,
        isVideoMode,
        inferenceInProgress,
        activeVideo,
        queueItems,
        activeQueueItemId,
        updateActivePopupTypeAction,
        addQueueItemsAction
    }) => {
    const [leftTabStatus, setLeftTabStatus] = useState(true);
    const [rightTabStatus, setRightTabStatus] = useState(true);
    const [showInferenceResults, setShowInferenceResults] = useState<boolean>(false);
    const [showBatchStatistics, setShowBatchStatistics] = useState<boolean>(false);
    const [leftPanel, setLeftPanel] = useState<LeftPanel>('images');
    const [lastTaskView, setLastTaskView] = useState<TaskView>('queue');
    const previewImageId = useVideoInferenceFlow(activeVideo?.id, inferenceInProgress,
        () => { setLeftTabStatus(true); setLeftPanel('images'); setRightTabStatus(true);
            setShowBatchStatistics(false); setShowInferenceResults(true); },
        () => { setRightTabStatus(true); setShowBatchStatistics(true); setShowInferenceResults(false); });
    const [isWindowDragActive, setIsWindowDragActive] = useState(false);
    const [videoProcessing, setVideoProcessing] = useState<VideoImportProgress | null>(null);
    const [browserTaskPreview, setBrowserTaskPreview] = useState<BrowserTaskPreview | null>(null);
    const [videoDepthPreview, setVideoDepthPreview] = useState<{videoId: string; open: boolean} | null>(null);
    const [inferencePreview, setInferencePreview] = useState<InferencePreviewSelection | null>(null);
    const [selectedBrowserResult, setSelectedBrowserResult] = useState(0);
    const importInProgress = useRef(false);
    const previewImageForDelete = useRef<string>();

    useEffect(() => {
        let allMediaSelection: Set<string> | null = null;
        const matchesShortcutMedia = (images: ImageData[]) => allMediaSelection?.size === images.length &&
            images.every(image => allMediaSelection.has(image.id));
        const allowsShortcut = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || store.getState().general.activePopupType) return false;
            const target = event.target;
            return !(target instanceof HTMLElement && (target.isContentEditable ||
                target.closest('input, textarea, select, [role="textbox"], [aria-modal="true"]')));
        };
        const handleSelectAll = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
                event.key.toLowerCase() !== 'a' || !allowsShortcut(event)) return;

            const {labels, video} = store.getState();
            if (!labels.imagesData.some(image => !image.isDeletedFrame)) return;

            event.preventDefault();
            if (event.repeat) return;
            window.getSelection()?.removeAllRanges();
            const endIndex = labels.imagesData.length - 1;
            // Clicking the only thumbnail can already select every image.
            // Toggle off only when a previous shortcut selected this media.
            const cancelSelection = matchesShortcutMedia(labels.imagesData) &&
                labels.imagesData.every(image => image.isSelected || image.isDeletedFrame);
            allMediaSelection = cancelSelection ? null : new Set(labels.imagesData.map(image => image.id));
            store.dispatch(selectAllImages(!cancelSelection));
            if (video.isVideoMode) {
                window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {
                    detail: cancelSelection ? null : {startIndex: 0, endIndex},
                }));
            }
        };
        const handleMediaEditing = (event: KeyboardEvent) => {
            if (!allowsShortcut(event)) return;
            if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
                event.key.toLowerCase() === 'z' && UndoActions.canUndo()) {
                event.preventDefault();
                event.stopPropagation();
                UndoActions.undo();
                return;
            }
            const deleteKey = event.key === 'Backspace' || event.key === 'Delete';
            if (deleteKey && event.shiftKey && (event.metaKey || event.ctrlKey) && !event.altKey) {
                event.preventDefault();
                event.stopPropagation();
                if (event.repeat) return;
                allMediaSelection = null;
                setInferencePreview(null);
                ImageActions.deleteSelectedMedia();
                return;
            }
            if (!allMediaSelection) return;
            if (event.key === 'Escape') allMediaSelection = null;
            // Mac keyboards send Backspace for ⌫ and Delete for Fn + ⌫.
            if (!deleteKey || event.altKey || event.shiftKey) return;

            const {imagesData: currentImages} = store.getState().labels;
            if (!matchesShortcutMedia(currentImages) ||
                !currentImages.some(image => image.isSelected)) {
                allMediaSelection = null;
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            allMediaSelection = null;
            setInferencePreview(null);
            LabelActions.deleteLabelsFromSelectedMedia(previewImageForDelete.current);
        };
        window.addEventListener('keydown', handleSelectAll);
        document.addEventListener('keydown', handleMediaEditing);
        return () => {
            window.removeEventListener('keydown', handleSelectAll);
            document.removeEventListener('keydown', handleMediaEditing);
        };
    }, [activeQueueItemId, isVideoMode, activeVideo?.id]);

    const handleBrowserTaskOutcome = useCallback((imageId: string, outcome: BrowserTaskOutcome | null) => {
        const state = store.getState();
        const frameIndex = state.labels.activeImageIndex;
        const videoId = state.video.isVideoMode ? state.video.activeVideo?.id : undefined;
        if (outcome?.depth && videoId) {
            setVideoDepthPreview(previous => previous?.videoId === videoId ? previous : {videoId, open: true});
            if (state.labels.imagesData[frameIndex]?.id === imageId) {
                setRightTabStatus(true);
                setShowBatchStatistics(false);
                setShowInferenceResults(true);
            }
            return;
        }
        if (state.labels.imagesData[frameIndex]?.id !== imageId) return;
        if (!outcome) {
            setBrowserTaskPreview(null);
            setSelectedBrowserResult(0);
            return;
        }
        if (outcome.digitAnnotation) {
            setRightTabStatus(true);
            setShowBatchStatistics(false);
            setShowInferenceResults(false);
            return;
        }
        const queueItemId = state.queue.activeQueueItemId;
        const annotationClearRevision = state.labels.imagesData[frameIndex]?.annotationClearRevision;
        setBrowserTaskPreview(previous => ({
            queueItemId, imageId, frameIndex, annotationClearRevision,
            outcomes: [...(previous?.annotationClearRevision === annotationClearRevision
                ? visibleBrowserTaskOutcome(previous, queueItemId, frameIndex, imageId, false) ?? [] : []), outcome],
        }));
        if (outcome.depth || outcome.digitClassification) {
            setRightTabStatus(true);
            setShowBatchStatistics(false);
            setShowInferenceResults(true);
        }
    }, []);

    const currentImage = imagesData[activeImageIndex];
    const currentImageId = currentImage?.id;
    useEffect(() => { setInferencePreview(null); }, [activeQueueItemId, currentImageId]);
    const videoId = isVideoMode ? activeVideo?.id : undefined;
    const hasVideoDepth = useMemo(() => isVideoMode &&
        imagesData.some(image => !image.isDeletedFrame && image.depthEstimate), [imagesData, isVideoMode]);
    const videoDepthOpen = Boolean(videoId && hasVideoDepth && videoDepthPreview?.videoId === videoId && videoDepthPreview.open);
    useEffect(() => {
        setVideoDepthPreview(previous => previous?.videoId === videoId ? previous : null);
    }, [activeQueueItemId, videoId]);
    const browserTaskOutcomes = visibleBrowserTaskOutcome(browserTaskPreview, activeQueueItemId,
        activeImageIndex, currentImageId, Boolean(activeVideo?.isPlaying));
    const previewCurrent = browserTaskPreview?.annotationClearRevision === currentImage?.annotationClearRevision;
    const imageOutcomes = previewCurrent ? browserTaskOutcomes?.filter(outcome => outcome.preview || outcome.maskOverlay) : undefined;
    const browserTaskOutcome = imageOutcomes?.[selectedBrowserResult] ?? imageOutcomes?.[0];
    previewImageForDelete.current = imageOutcomes?.length ? currentImageId : undefined;
    const savedDepth = currentImage?.depthEstimate;
    const openSavedDepth = () => {
        if (!currentImageId || !savedDepth?.preview) return;
        if (videoId) {
            setVideoDepthPreview({videoId, open: true});
            return;
        }
        const existing = imageOutcomes?.findIndex(outcome =>
            outcome.depth && outcome.preview === savedDepth.preview) ?? -1;
        if (existing >= 0) {
            setSelectedBrowserResult(existing);
        } else {
            handleBrowserTaskOutcome(currentImageId, createDepthPreview(savedDepth));
            setSelectedBrowserResult(imageOutcomes?.length ?? 0);
        }
    };

    useEffect(() => {
        if (browserTaskPreview && !browserTaskOutcomes) {
            setBrowserTaskPreview(null);
            setSelectedBrowserResult(0);
        }
    }, [browserTaskPreview, browserTaskOutcomes]);

    // Task Manager 浮动面板开关 + 固定状态 + 按钮 ref
    const [taskPanelOpen, setTaskPanelOpen] = useState(false);
    const [taskPanelPinned, setTaskPanelPinned] = useState(false);
    const taskButtonRef = useRef<HTMLDivElement>(null);
    const taskClickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 画布被挤到不可用时自动收起左右内容侧栏，空间恢复后重新展开此前被自动折叠的面板。
    const applyAutoSidePanelState = (next: SidePanelOpenState, previous: SidePanelOpenState) => {
        setLeftTabStatus(next.leftTabStatus);
        setRightTabStatus(next.rightTabStatus);
        const closedPanel = (previous.leftTabStatus && !next.leftTabStatus)
            || (previous.rightTabStatus && !next.rightTabStatus);
        if (!closedPanel) return;
        // 侧栏各自压过一层上下文历史，回退到编辑器上下文，避免快捷键继续被侧栏拦截。
        for (let attempt = 0; attempt < 2; attempt++) {
            const active = GeneralSelector.getActiveContext();
            if (active !== ContextType.LEFT_NAVBAR && active !== ContextType.RIGHT_NAVBAR) break;
            ContextManager.restoreCtx();
            if (GeneralSelector.getActiveContext() === active) break;
        }
    };
    useAutoCollapseSidePanels(
        windowSize?.width,
        {leftTabStatus, rightTabStatus},
        applyAutoSidePanelState
    );

    const handleTaskButtonClick = useCallback(() => {
        if (taskClickTimer.current !== null) {
            // 双击：固定/取消固定
            clearTimeout(taskClickTimer.current);
            taskClickTimer.current = null;
            setTaskPanelOpen(true);
            setTaskPanelPinned(p => !p);
        } else {
            taskClickTimer.current = setTimeout(() => {
                taskClickTimer.current = null;
                // 单击：切换开关，关闭时清除固定
                setTaskPanelOpen(o => {
                    if (o) setTaskPanelPinned(false);
                    return !o;
                });
            }, 220);
        }
    }, []);

    // 监听 window 级别的拖拽，确保 canvas/Scrollbars 不会阻断 drop 事件
    useEffect(() => {
        let dragCounter = 0;
        const isFileDrag = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files');
        const onDragEnter = (event: DragEvent) => {
            if (!isFileDrag(event)) return;
            dragCounter++;
            setIsWindowDragActive(true);
        };
        const onDragLeave = () => {
            dragCounter--;
            if (dragCounter <= 0) { dragCounter = 0; setIsWindowDragActive(false); }
        };
        const onDrop = () => { dragCounter = 0; setIsWindowDragActive(false); };
        window.addEventListener('dragenter', onDragEnter);
        window.addEventListener('dragleave', onDragLeave);
        window.addEventListener('drop', onDrop);
        return () => {
            window.removeEventListener('dragenter', onDragEnter);
            window.removeEventListener('dragleave', onDragLeave);
            window.removeEventListener('drop', onDrop);
        };
    }, []);
    
    const currentTexts = LanguageConfig[language];
    
    // 批量推理完成后自动弹出统计面板
    useEffect(() => {
        const handleBatchComplete = (e: Event) => {
            if (isVideoMode) return;
            const count = (e as CustomEvent).detail?.count ?? 0;
            if (count > 2) {
                EditorModel.lastBatchInferenceImageCount = 0;
                setRightTabStatus(true);
                setShowBatchStatistics(true);
                setShowInferenceResults(false);
            }
        };
        window.addEventListener('batchInferenceComplete', handleBatchComplete);
        return () => window.removeEventListener('batchInferenceComplete', handleBatchComplete);
    }, [isVideoMode]);

    // 监听标注数据变化并触发自动保存
    // 5 秒防抖：只有 imagesData 引用变化（标注增删改）才触发，
    // 切帧(activeImageIndex)和切语言不触发保存。
    const saveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (imagesData.length > 0) {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
            }

            saveTimeoutRef.current = setTimeout(() => {
                AutoSaveService.saveCurrentState();
                saveTimeoutRef.current = null;
            }, 5000); // 5秒防抖，避免频繁保存
        }

        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
                saveTimeoutRef.current = null;
            }
        };
    }, [imagesData]);

    // 拖拽上传功能 - 支持图片和视频（仅拖拽，不支持点击）
    // handleFileDrop 也被 QueueList 侧边栏的 opensight:drop-files 事件复用
    const handleFileDrop = useCallback(async (files: File[]) => {
        if (files.length === 0 || importInProgress.current) return;
        importInProgress.current = true;
        try {
            const sortedFiles = sortBy(files, (item: File) => item.name);

            // 标注文件优先：拦截并转交导入弹窗
            const ANNOTATION_EXTS = ['.json', '.txt', '.xml', '.zip'];
            const annotationFiles = sortedFiles.filter(f =>
                ANNOTATION_EXTS.some(ext => f.name.toLowerCase().endsWith(ext))
            );
            if (annotationFiles.length > 0) {
                PendingImportFiles.set(annotationFiles);
                updateActivePopupTypeAction(PopupWindowType.IMPORT_ANNOTATIONS);
                return;
            }

            const newQueueItems = await createDroppedMediaQueueItems(sortedFiles, setVideoProcessing);
            await openNewQueueBatch(newQueueItems, addQueueItemsAction);
        } catch (error) {
            const note = NotificationUtil.createErrorNotification({
                header: language === Language.CHINESE ? '新批次处理未完成' : 'Batch import incomplete',
                description: error instanceof Error ? error.message : String(error),
            });
            store.dispatch(submitNewNotification(note));
            setTimeout(() => store.dispatch(deleteNotificationById(note.id)), 8000);
        } finally {
            importInProgress.current = false;
        }
    }, [addQueueItemsAction, updateActivePopupTypeAction, language]);

    const {getRootProps, getInputProps, isDragActive, open: openFileDialog} = useDropzone({
        noClick: true,
        noKeyboard: true,
        accept: {
            'image/*': ['.jpeg', '.png', '.jpg'],
            'video/*': ['.mp4', '.mov', '.avi', '.webm'],
            'application/json': ['.json'],
            'text/plain': ['.txt'],
            'application/xml': ['.xml'],
            'text/xml': ['.xml'],
            'application/zip': ['.zip'],
            'application/x-zip-compressed': ['.zip'],
            'application/octet-stream': ['.zip'],
        },
        onDrop: handleFileDrop,
    } as DropzoneOptions);

    useEffect(() => {
        const handler = (e: Event) => handleFileDrop((e as CustomEvent<File[]>).detail);
        window.addEventListener('opensight:drop-files', handler);
        return () => window.removeEventListener('opensight:drop-files', handler);
    }, [handleFileDrop]);

    const calculateEditorSize = (): ISize => {
        if (windowSize) {
            const leftTabWidth = leftTabStatus ? Settings.SIDE_NAVIGATION_BAR_WIDTH_OPEN_PX : Settings.SIDE_NAVIGATION_BAR_WIDTH_CLOSED_PX;
            const rightTabWidth = rightTabStatus ? Settings.SIDE_NAVIGATION_BAR_WIDTH_OPEN_PX : Settings.SIDE_NAVIGATION_BAR_WIDTH_CLOSED_PX;
            return {
                width: windowSize.width - leftTabWidth - rightTabWidth,
                height: windowSize.height - Settings.TOP_NAVIGATION_BAR_HEIGHT_PX
                    - Settings.EDITOR_BOTTOM_NAVIGATION_BAR_HEIGHT_PX - Settings.EDITOR_TOP_NAVIGATION_BAR_HEIGHT_PX,
            }
        }
        else
            return null;
    };

    const selectLeftPanel = (panel: LeftPanel) => {
        if (!leftTabStatus) {
            setLeftTabStatus(true);
            setLeftPanel(panel);
            ContextManager.switchCtx(ContextType.LEFT_NAVBAR);
        }
        else if (leftPanel === panel) {
            setLeftTabStatus(false);
            ContextManager.restoreCtx();
        }
        else {
            setLeftPanel(panel);
        }
    };

    const leftSideBarCompanionRender = () => {
        return <>
            <VerticalEditorButton
                label={currentTexts.images}
                image={'/ico/makesense-images.png'}
                imageAlt={'images'}
                onClick={() => selectLeftPanel('images')}
                isActive={leftTabStatus && leftPanel === 'images'}
                style={{top: '81px'}}
            />
            <VerticalEditorButton
                label={language === Language.CHINESE ? '工作任务' : 'Tasks'}
                image={'/ico/files.png'}
                imageAlt={'tasks'}
                onClick={() => selectLeftPanel(leftPanel === 'images' ? lastTaskView : leftPanel)}
                isActive={leftTabStatus && leftPanel !== 'images'}
                style={{top: '167px'}}
            />
            <div className='VersionWatermark' onClick={() => updateActivePopupTypeAction(PopupWindowType.CHANGELOG)}>
                v{appVersion}({appEdition})
            </div>
        </>
    };

    const leftSideBarRender = () => {
        if (leftPanel === 'images') return <ImagesList/>;
        const zh = language === Language.CHINESE;
        return <div className='QueueHistoryPanel'>
            <div className='QueueHistoryPanel__header'>
                <div className='QueueHistoryPanel__tabs' role='group'
                    aria-label={zh ? '任务视图' : 'Task views'}>
                    <button type='button' aria-pressed={leftPanel === 'queue'}
                        onClick={() => {
                            setLastTaskView('queue');
                            setLeftPanel('queue');
                        }}>
                        {isDemoMode ? (zh ? '当前队列' : 'Current queue') : currentTexts.queue}
                    </button>
                    <button type='button' aria-pressed={leftPanel === 'history'}
                        onClick={() => {
                            setLastTaskView('history');
                            setLeftPanel('history');
                        }}>
                        {isDemoMode ? (zh ? '固定示例' : 'Built-in examples') : (zh ? '历史任务' : 'Task History')}
                    </button>
                </div>
            </div>
            {leftPanel === 'history' ? <HistoryTasks language={language} embedded
                activeQueueItemId={activeQueueItemId} queueItems={queueItems} imagesData={imagesData}
                onImageExampleOpened={() => setLeftPanel(current => current === 'history' ? 'images' : current)}
            /> : <QueueList/>}
        </div>;
    };

    type RightPanel = 'labels' | 'inference' | 'statistics';
    const activeRightPanel: RightPanel = showBatchStatistics ? 'statistics' : showInferenceResults ? 'inference' : 'labels';

    const switchRightPanel = (target: RightPanel) => {
        if (!rightTabStatus) {
            setRightTabStatus(true);
            ContextManager.switchCtx(ContextType.RIGHT_NAVBAR);
        } else if (activeRightPanel === target) {
            setRightTabStatus(false);
            ContextManager.restoreCtx();
            // reset
            setShowInferenceResults(false);
            setShowBatchStatistics(false);
            return;
        }
        setShowInferenceResults(target === 'inference');
        setShowBatchStatistics(target === 'statistics');
    };

    const rightSideBarButtonOnClick = () => switchRightPanel('labels');
    const inferenceResultsButtonOnClick = () => switchRightPanel('inference');
    const batchStatisticsButtonOnClick = () => switchRightPanel('statistics');

    const rightSideBarCompanionRender = () => {
        return <>
            <VerticalEditorButton
                label={currentTexts.labels}
                image={'/ico/tags.png'}
                imageAlt={'labels'}
                onClick={rightSideBarButtonOnClick}
                isActive={rightTabStatus && activeRightPanel === 'labels'}
                style={{top: '81px'}}
            />
            <InferenceResultsButton
                onToggle={inferenceResultsButtonOnClick}
                isActive={rightTabStatus && activeRightPanel === 'inference'}
            />
            <VerticalEditorButton
                label={language === Language.CHINESE ? '统计情况' : 'Statistics'}
                image={'/ico/stats.png'}
                imageAlt={'batch statistics'}
                onClick={batchStatisticsButtonOnClick}
                isActive={rightTabStatus && activeRightPanel === 'statistics'}
                style={{top: '253px'}}
            />
            <TaskManagerButton
                buttonRef={taskButtonRef}
                isActive={taskPanelOpen}
                isPinned={taskPanelPinned}
                onClick={handleTaskButtonClick}
            />
        </>
    };

    const rightSideBarRender = () => {
        if (showBatchStatistics) return <BatchStatisticsView/>;
        if (showInferenceResults) return <InferenceResultsView previewImageId={previewImageId}
            onPreviewResult={setInferencePreview}
            depth={browserTaskOutcome?.depth || savedDepth}
            depthPreview={browserTaskOutcome?.depth ? browserTaskOutcome.preview : savedDepth?.preview}
            onOpenDepthPreview={savedDepth?.preview ? openSavedDepth : undefined}/>;
        return <LabelsToolkit/>;
    };

    const activeQueueItem = queueItems.find(item => item.id === activeQueueItemId);

    return (
        <div className='EditorContainer'>
            <SideNavigationBar
                direction={Direction.LEFT}
                isOpen={leftTabStatus}
                isWithContext={activeContext === ContextType.LEFT_NAVBAR}
                renderCompanion={leftSideBarCompanionRender}
                renderContent={leftSideBarRender}
                key='left-side-navigation-bar'
            />
            <div 
                {...getRootProps({
                    className: `EditorWrapper ${isVideoMode ? 'VideoMode' : ''} ${isDragActive ? 'drag-active' : ''}`,
                    onMouseDown: () => {
                        // 只有在非拖拽状态下才切换上下文
                        if (!isDragActive) {
                            ContextManager.switchCtx(ContextType.EDITOR);
                        }
                    }
                })}
                key='editor-wrapper'
            >
                <input {...getInputProps()} style={{ display: 'none' }} />
                {/* 拖拽捕获层：当 canvas/Scrollbars 存在时确保 drop 事件能被 dropzone 接收。
                    top: 40px 让 EditorTopNavigationBar（高度即 40px）保留自己的背景，
                    避免拖拽时整条工具栏也被蓝色蒙层覆盖。 */}
                {isWindowDragActive && (
                    <div style={{
                        position: 'absolute',
                        top: projectType === ProjectType.OBJECT_DETECTION ? 40 : 0,
                        left: 0, right: 0, bottom: 0,
                        zIndex: 500, pointerEvents: 'all',
                        backgroundColor: 'rgba(0, 120, 212, 0.08)'
                    }} onDragOver={event => event.preventDefault()}>
                        <div className='CanvasDropPrompt' aria-hidden='true'>
                            {language === Language.CHINESE
                                ? '松开以新建批次，原批次进度会先保存'
                                : 'Drop to open a new batch; current progress saves first'}
                        </div>
                    </div>
                )}
                {projectType === ProjectType.OBJECT_DETECTION && <EditorTopNavigationBar
                    key='editor-top-navigation-bar'
                    onBrowserTaskOutcome={handleBrowserTaskOutcome}
                />}
                <EditorViewportContent
                    activeQueueItem={activeQueueItem}
                    language={language}
                    isVideoMode={isVideoMode && !!activeVideo}
                    imageData={imagesData[activeImageIndex]}
                    totalImageCount={imagesData.length}
                    size={calculateEditorSize()}
                    videoProcessing={videoProcessing}
                    isDragActive={isDragActive}
                    openFileDialog={openFileDialog}
                    browserTaskOutcome={browserTaskOutcome}
                    browserTaskOutcomes={imageOutcomes}
                    selectedBrowserResult={selectedBrowserResult}
                    videoDepthOpen={videoDepthOpen}
                    onCloseVideoDepth={() => {
                        if (videoId) setVideoDepthPreview({videoId, open: false});
                    }}
                    onSelectBrowserResult={setSelectedBrowserResult}
                    onCloseBrowserTaskOutcome={() => {
                        setBrowserTaskPreview(previous => {
                            const textOutcomes = previous?.outcomes.filter(outcome => !outcome.preview);
                            return textOutcomes?.length ? {...previous, outcomes: textOutcomes} : null;
                        });
                        setSelectedBrowserResult(0);
                    }}
                />
            </div>
            {inferencePreview && <ResultImagePreview
                result={inferencePreview.result} image={inferencePreview.image}
                language={language} onClose={() => setInferencePreview(null)}/>}
            <SideNavigationBar
                direction={Direction.RIGHT}
                isOpen={rightTabStatus}
                isWithContext={activeContext === ContextType.RIGHT_NAVBAR}
                renderCompanion={rightSideBarCompanionRender}
                renderContent={rightSideBarRender}
                key='right-side-navigation-bar'
            />
            {taskPanelOpen && (
                <TaskManagerPanel
                    onClose={() => { setTaskPanelOpen(false); setTaskPanelPinned(false); }}
                    excludeRef={taskButtonRef}
                    anchorRef={taskButtonRef}
                    pinned={taskPanelPinned}
                />
            )}
        </div>
    );
};

const mapDispatchToProps = {
    updateActivePopupTypeAction: updateActivePopupType,
    addQueueItemsAction: addQueueItems,
    updateQueueItemAction: updateQueueItem
};

const mapStateToProps = (state: AppState) => ({
    windowSize: state.general.windowSize,
    activeImageIndex: state.labels.activeImageIndex,
    imagesData: state.labels.imagesData,
    activeContext: state.general.activeContext,
    projectType: state.general.projectData.type,
    language: state.general.language,
    isVideoMode: state.video?.isVideoMode || false,
    inferenceInProgress: !!state.video?.isVideoMode && state.ai.isFullImageInferenceInProgress,
    activeVideo: state.video?.activeVideo || null,
    queueItems: state.queue?.items || [],
    activeQueueItemId: state.queue?.activeQueueItemId || null
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(EditorContainer);
