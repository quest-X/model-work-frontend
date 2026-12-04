import {requestedImageIndices} from '../../../utils/InferenceTargets';
import { ContextType } from '../../../data/enums/ContextType';
import './EditorTopNavigationBar.scss';
import React, { useEffect, useLayoutEffect, useMemo, useCallback, useState, useRef } from 'react';
import classNames from 'classnames';
import { AppState } from '../../../store';
import { store } from '../../../index';
import { connect } from 'react-redux';
import { updateSmartAnnotationActiveStatus, updateCrossHairVisible, updateImageDragModeStatus, updateActivePopupType, updateCustomCursorStyle, updateEraserMode, updateEraserFineMode, updateTrackingModeStatus, updateSamNegativeMode } from '../../../store/general/actionCreators';
import { PopupWindowType } from '../../../data/enums/PopupWindowType';
import { CustomCursorStyle } from '../../../data/enums/CustomCursorStyle';
import { ImageButton } from '../../Common/ImageButton/ImageButton';
import { ViewPortActions } from '../../../logic/actions/ViewPortActions';
import { LabelsSelector } from '../../../store/selectors/LabelsSelector';
import { ImageData } from '../../../store/labels/types';
import { LabelType } from '../../../data/enums/LabelType';
import { AISelector } from '../../../store/selectors/AISelector';
import { updateActiveLabelType as updateActiveLabelTypeAction, updateActiveLabelViewType as updateActiveLabelViewTypeAction } from '../../../store/labels/actionCreators';
import { ISize } from '../../../interfaces/ISize';
import { AIActions } from '../../../logic/actions/AIActions';
import { Fade, styled, Tooltip, tooltipClasses, TooltipProps } from '@mui/material';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {EditorModel} from '../../../staticModels/EditorModel';
import { updateFullImageInferenceStatus as updateFullImageInferenceStatusAction, toggleImageAILabelsVisibility as toggleImageAILabelsVisibilityAction, toggleImageSegmentationLabelsVisibility as toggleImageSegmentationLabelsVisibilityAction, addInferenceHistory as addInferenceHistoryAction } from '../../../store/ai/actionCreators';
import { AIDetectionActions } from '../../../logic/actions/AIDetectionActions';
import { AISegmentationActions } from '../../../logic/actions/AISegmentationActions';
import { DetectionAPIDetector } from '../../../ai/DetectionAPIDetector';
import { getEngineBaseUrl } from '../../../utils/DefaultBackendUrl';
import { ActiveModel } from '../../../ai/ActiveModel';
import { SmartAnnotationActions } from '../../../logic/actions/SmartAnnotationActions';
import {recognizeCurrentImage} from '../../../logic/actions/BrowserOcrActions';
import { AIModelsSelector } from '../../../store/selectors/AIModelsSelector';
import { YOLO_MODEL_FAMILIES, SEG_MODEL_FAMILIES, prepareModelLoad, YOLOModelFamily } from '../../PopupView/CallModelPopup/CallModelPopup';
import { EditorActions } from '../../../logic/actions/EditorActions';
import { ObjectTrackingActions } from '../../../logic/actions/ObjectTrackingActions';
import { submitNewNotification, deleteNotificationById, updateNotificationById } from '../../../store/notifications/actionCreators';
import { getTimelineRange, FrameRange } from '../VideoTimeline/VideoTimeline';
import { NotificationUtil } from '../../../utils/NotificationUtil';
import { inferModelTaskFromName } from '../../../utils/ModelTaskUtil';
import { isDemoMode } from '../../../demo/DemoMode';
import {selectBrowserDetector} from '../../../demo/BrowserObjectDetector';
import {BROWSER_MODEL_STAGE_EVENT, BrowserModelStage} from '../../../demo/BrowserModelStage';
import {BROWSER_SAM_MODEL} from '../../../demo/BrowserSam';
import {DEMO_MODEL_SELECTED, demoInferenceModels, formatDemoModelName} from '../../../demo/DemoInferenceCatalog';
import {runBrowserTask, BrowserTaskOutcome} from '../../../logic/actions/BrowserTaskActions';
const imageHasLabels = (image: ImageData | null): boolean =>
    (image?.labelRects?.length || 0) > 0 || (image?.labelPolygons?.length || 0) > 0;

const BUTTON_SIZE: ISize = { width: 30, height: 30 };
const BUTTON_PADDING: number = 10;

// 顶栏宽度不足时按此顺序把按钮组收进“更多工具”菜单（先收次要的）。
const TOOLBAR_GROUP_ORDER = ['accept-reject', 'annotation-tools', 'zoom', 'drawing-tools'] as const;
type ToolbarGroupKey = typeof TOOLBAR_GROUP_ORDER[number];
const TOOLBAR_GROUP_GAP = 11; // 组间距 + 右侧分隔线
const TOOLBAR_OVERFLOW_WIDTH = 32;

type InferenceChoice = {id: string; label: string; kind: 'model'; name: string};
type ModelDropdownEntry = {
    name: string;
    label: string;
    displayName: string;
    group: 'custom' | 'models';
    task: typeof demoInferenceModels[number]['task'];
};

const StyledTooltip = styled(({ className, ...props }: TooltipProps) => (
    <Tooltip {...props} classes={{ popper: className }} />
  ))(({ theme }) => ({
    [`& .${tooltipClasses.tooltip}`]: {
        backgroundColor: '#171717',
        color: '#ffffff',
        boxShadow: theme.shadows[1],
        fontSize: 12,
        maxWidth: 200,
        textAlign: 'center'
    },
  }));



const getButtonWithTooltip = (
    key: string,
    tooltipMessage: string,
    imageSrc: string,
    imageAlt: string,
    isActive: boolean,
    href?: string,
    onClick?: () => void,
    isDisabled?: boolean,
    onDoubleClick?: () => void,
    externalClassName?: string,
): React.ReactElement => {
    return <StyledTooltip
        key={key}
        disableFocusListener={true}
        title={tooltipMessage}
        TransitionComponent={Fade}
        TransitionProps={{ timeout: 600 }}
        placement='bottom'
    >
        <div>
            <ImageButton
                buttonSize={BUTTON_SIZE}
                padding={BUTTON_PADDING}
                image={imageSrc}
                imageAlt={imageAlt}
                href={href}
                onClick={isDisabled ? undefined : onClick}
                onDoubleClick={isDisabled ? undefined : onDoubleClick}
                isActive={isActive}
                isDisabled={isDisabled}
                externalClassName={externalClassName}
            />
        </div>
    </StyledTooltip>;
};

interface IProps {
    onBrowserTaskOutcome?: (imageId: string, outcome: BrowserTaskOutcome | null) => void;
    activeContext: ContextType;
    updateImageDragModeStatusAction: (imageDragMode: boolean) => void;
    updateSmartAnnotationActiveStatusAction: (smartAnnotationActive: boolean) => void;
    updateCrossHairVisibleAction: (crossHairVisible: boolean) => void;
    updateTrackingModeStatusAction: (trackingMode: boolean) => void;
    trackingMode: boolean;
    updateActivePopupTypeAction: (popupType: PopupWindowType) => void;
    updateFullImageInferenceStatus: (isInProgress: boolean) => void;
    toggleImageAILabelsVisibility: (imageId: string) => void;
    toggleImageSegmentationLabelsVisibility: (imageId: string) => void;
    addInferenceHistory: (imageId: string, detectedCount: number, success?: boolean) => void;
    imageDragMode: boolean;
    smartAnnotationActive: boolean;
    crossHairVisible: boolean;
    samNegativeMode: boolean;
    updateSamNegativeModeAction: (v: boolean) => void;
    eraserMode: boolean;
    eraserFineMode: boolean;
    updateEraserModeAction: (eraserMode: boolean) => void;
    isFullImageInferenceInProgress: boolean;
    imageAIStates: AppState['ai']['imageAIStates'];
    activeLabelType: LabelType;
    language: Language;
    isAIDisabled: boolean;
    activeImageIndex: number;
    imagesData: ImageData[];
    hasDetectionModel: boolean;
    hasExtensionEngine: boolean;
    updateActiveLabelType: (activeLabelType: LabelType) => void;
    updateActiveLabelViewType: (activeLabelViewType: LabelType) => void;
}

function getLabelToggleState(imageCount: number, imageAIStates: IProps['imageAIStates']) {
    const activeImageData = LabelsSelector.getActiveImageData();
    const hasImage = imageCount > 0;
    const aiState = activeImageData ? imageAIStates.get(activeImageData.id) : null;
    const rectsVisible = aiState?.aiLabelsVisible ?? true;
    const polysVisible = aiState?.segmentationLabelsVisible ?? true;
    const anyVisible = rectsVisible || polysVisible;
    const hasAnyLabel = hasImage && (
        imageHasLabels(activeImageData)
    );
    const isDisabled = !hasImage || !hasAnyLabel;
    const icon = isDisabled ? 'ico/eye-slash.png'
        : anyVisible ? 'ico/eye.png' : 'ico/eye-off.png';
    return {anyVisible, isDisabled, icon};
}

function getInferenceTargets(imagesData: ImageData[], activeImageData: ImageData, range: FrameRange | null) {
    const indices = requestedImageIndices(imagesData.length);
    if (indices) return {isBatchMode: indices.length > 1, targets: indices.map(index => imagesData[index])};
    const selectedImages = imagesData.filter((img: ImageData) => img.isSelected);
    const targets = range
        ? imagesData.slice(range.startFrame, range.endFrame + 1)
        : selectedImages.length > 0 ? selectedImages : [activeImageData];
    return {isBatchMode: targets.length > 1, targets};
}

function getSmartAnnotationTooltip(smartAnnotationActive: boolean, samNegativeMode: boolean, language: Language, canUsePointPrompt: boolean): string {
    if (!canUsePointPrompt) {
        return language === 'zh' ? '点提示自动分割（需先加载 SAM 分割模型）' : 'Point-prompt auto segmentation (load a SAM segmentation model first)';
    }
    if (isDemoMode && !smartAnnotationActive) {
        return language === 'zh' ? '绘制点' : 'Point-prompt segmentation (selects Meta/SAM ViT-B)';
    }
    return smartAnnotationActive
    ? (samNegativeMode
        ? (language === 'zh' ? '负点模式（单击关闭）' : 'Negative mode (click to close)')
        : (language === 'zh' ? '点提示模式（左键正点，右键负点）' : 'Point prompt mode (left-click positive, right-click negative)'))
    : (language === 'zh' ? '点提示自动分割：在目标上单击放置正点，推理时自动生成完整分割；右键放置负点排除区域' : 'Point-prompt auto segmentation: click on a target to place a positive point and infer the full segmentation; right-click for a negative point');
}

function inferenceUnavailable(noImages: boolean, multi: boolean, noModels: boolean) {
    return noImages || (multi && noModels);
}
function hasInference(models: unknown[]) { return models.length > 0; }

const EditorTopNavigationBar: React.FC<IProps> = React.memo(function EditorTopNavigationBarView(
    {
        activeContext,
        onBrowserTaskOutcome,
        updateImageDragModeStatusAction,
        updateSmartAnnotationActiveStatusAction,
        updateCrossHairVisibleAction,
        updateTrackingModeStatusAction,
        trackingMode,
        updateActivePopupTypeAction,
        updateFullImageInferenceStatus,
        toggleImageAILabelsVisibility,
        toggleImageSegmentationLabelsVisibility,
        imageDragMode,
        smartAnnotationActive,
        crossHairVisible,
        samNegativeMode,
        updateSamNegativeModeAction,
        eraserMode,
        eraserFineMode,
        updateEraserModeAction,
        isFullImageInferenceInProgress,
        imageAIStates,
        activeLabelType,
        language,
        activeImageIndex,
        imagesData,
        updateActiveLabelType,
        updateActiveLabelViewType,
    }: IProps) {
    const currentTexts = useMemo(() => LanguageConfig[language], [language]);


    // 辅助函数：检查图片是否真的有AI生成的标签


    // 新的设计不需要复杂的状态同步，因为状态完全基于用户操作和分割历史
    const getClassName = () => {
        return classNames(
            'EditorTopNavigationBar',
            {
                'with-context': activeContext === ContextType.EDITOR
            }
        );
    };



    // 绘制工具同步右侧标签视图。
    const onToolClick = useCallback((toolType: LabelType) => {
        if (smartAnnotationActive) {
            updateSmartAnnotationActiveStatusAction(false);
        }
        // 切换任何工具时无条件关闭橡皮擦（避免 stale closure 漏掉 eraserMode=true 的情况）
        updateEraserModeAction(false);
        const nextTool = toolType !== LabelType.ALL && !smartAnnotationActive && !eraserMode
            && activeLabelType === toolType ? LabelType.ALL : toolType;
        updateActiveLabelType(nextTool);
        updateActiveLabelViewType(nextTool);
        // 切换工具时重置 cursor 到 DEFAULT —— 避免从 ALL 视图切过来时 GRAB 光标残留
        store.dispatch(updateCustomCursorStyle(CustomCursorStyle.DEFAULT));
    }, [smartAnnotationActive, eraserMode, activeLabelType, updateSmartAnnotationActiveStatusAction, updateActiveLabelType, updateActiveLabelViewType, updateEraserModeAction]);

    // 橡皮擦按钮 —— 2 状态切换：整体擦除 ↔ 局部擦除
    // 首次点击激活橡皮擦（进入整体擦除），之后每次点击在整体/局部之间切换
    // 退出橡皮擦：点击其他工具按钮（查看标签/绘制矩形框/绘制多边形）
    const eraserOnClick = useCallback(() => {
        if (!eraserMode) {
            // 未激活 → 默认局部擦除
            updateEraserModeAction(true);
            store.dispatch(updateEraserFineMode(true));
            if (smartAnnotationActive) updateSmartAnnotationActiveStatusAction(false);
            if (trackingMode) updateTrackingModeStatusAction(false);
            if (imageDragMode) updateImageDragModeStatusAction(false);
            updateActiveLabelType(LabelType.ALL);
            store.dispatch(updateCustomCursorStyle(CustomCursorStyle.DEFAULT));
        } else {
            // 已激活 → 在整体/局部之间切换
            store.dispatch(updateEraserFineMode(!eraserFineMode));
        }
    }, [eraserMode, eraserFineMode, smartAnnotationActive, trackingMode, imageDragMode, updateEraserModeAction,
        updateSmartAnnotationActiveStatusAction, updateTrackingModeStatusAction, updateImageDragModeStatusAction, updateActiveLabelType]);

    // 显示/隐藏标签按钮 —— 同时控制矩形框和多边形
    // 默认可见：未被显式隐藏前两个 flag 都是 true
    const toggleAILabelsOnClick = useCallback(() => {
        const activeImageData = LabelsSelector.getActiveImageData();
        if (!activeImageData) return;
        const aiState = imageAIStates.get(activeImageData.id);
        const rectsVisible = aiState?.aiLabelsVisible ?? true;
        const polysVisible = aiState?.segmentationLabelsVisible ?? true;
        const anyVisible = rectsVisible || polysVisible;
        // 若任一可见 → 全部隐藏；若都不可见 → 全部显示
        const target = !anyVisible;
        if (rectsVisible !== target) {
            toggleImageAILabelsVisibility(activeImageData.id);
        }
        if (polysVisible !== target) {
            toggleImageSegmentationLabelsVisibility(activeImageData.id);
        }
        queueMicrotask(() => { EditorActions.fullRender(); });
    }, [toggleImageAILabelsVisibility, toggleImageSegmentationLabelsVisibility, imageAIStates]);

    // ── 时间轴选区（Shift+拖拽）──
    const [timelineRange, setTimelineRange] = useState<FrameRange | null>(getTimelineRange());
    useEffect(() => {
        const handler = () => setTimelineRange(getTimelineRange());
        window.addEventListener('timelineRangeChange', handler);
        return () => window.removeEventListener('timelineRangeChange', handler);
    }, []);

    // ── 顶栏自适应：空间不足时按优先级把按钮组收进“更多工具”菜单 ──
    const withAI = (activeLabelType === LabelType.RECT || activeLabelType === LabelType.ALL)
        && AISelector.isRoboflowAPIModelLoaded();
    const toolbarRef = useRef<HTMLDivElement>(null);
    const toolbarRightRef = useRef<HTMLDivElement>(null);
    const toolbarGroupRefs = useRef<Partial<Record<ToolbarGroupKey, HTMLDivElement | null>>>({});
    const toolbarGroupWidthsRef = useRef<Partial<Record<ToolbarGroupKey, number>>>({});
    const toolbarOverflowRef = useRef<HTMLDivElement>(null);
    const [collapsedToolbarGroups, setCollapsedToolbarGroups] = useState<ToolbarGroupKey[]>([]);
    const [toolbarOverflowOpen, setToolbarOverflowOpen] = useState(false);

    const measureToolbar = useCallback(() => {
        const bar = toolbarRef.current;
        if (!bar) return;
        // 组被收进菜单后不再参与布局，记住上次量到的自然宽度即可继续计算。
        (Object.keys(toolbarGroupRefs.current) as ToolbarGroupKey[]).forEach(key => {
            const width = toolbarGroupRefs.current[key]?.getBoundingClientRect().width ?? 0;
            if (width > 0) toolbarGroupWidthsRef.current[key] = width;
        });
        const present = TOOLBAR_GROUP_ORDER.filter(key => key !== 'accept-reject' || withAI);
        const available = bar.clientWidth - BUTTON_PADDING;
        let total = toolbarRightRef.current?.getBoundingClientRect().width ?? 0;
        present.forEach(key => { total += (toolbarGroupWidthsRef.current[key] ?? 0) + TOOLBAR_GROUP_GAP; });
        const next: ToolbarGroupKey[] = [];
        if (total > available) {
            let remaining = total;
            for (const key of TOOLBAR_GROUP_ORDER) {
                if (!present.includes(key)) continue;
                remaining -= (toolbarGroupWidthsRef.current[key] ?? 0) + TOOLBAR_GROUP_GAP;
                next.push(key);
                if (remaining + TOOLBAR_OVERFLOW_WIDTH <= available) break;
            }
        }
        setCollapsedToolbarGroups(prev =>
            prev.length === next.length && prev.every((key, index) => key === next[index]) ? prev : next);
        if (next.length === 0) setToolbarOverflowOpen(false);
    }, [withAI]);

    useLayoutEffect(() => { measureToolbar(); });

    useEffect(() => {
        const bar = toolbarRef.current;
        if (!bar || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(() => measureToolbar());
        observer.observe(bar);
        return () => observer.disconnect();
    }, [measureToolbar]);

    useEffect(() => {
        if (!toolbarOverflowOpen) return undefined;
        const handlePointerDown = (event: MouseEvent) => {
            if (!toolbarOverflowRef.current?.contains(event.target as Node)) setToolbarOverflowOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setToolbarOverflowOpen(false);
        };
        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [toolbarOverflowOpen]);

    // ── 推理下拉菜单 ──
    const [showInferenceMenu, setShowInferenceMenu] = useState(false);
    const inferenceMenuRef = useRef<HTMLDivElement>(null);
    const [selectedModelNames, setSelectedModelNames] = useState<string[]>([]);
    const [useModelMultiSelect, setUseModelMultiSelect] = useState(false);
    const [runningModelLabel, setRunningModelLabel] = useState('');
    const [browserModelStage, setBrowserModelStage] = useState<BrowserModelStage>(null);
    const browserPlanRunning = useRef(false);
    const browserProgressId = useRef<string | null>(null);
    useEffect(() => {
        if (!isDemoMode) return undefined;
        const onStage = (event: Event) => {
            if (!browserPlanRunning.current) return;
            const stage = (event as CustomEvent<BrowserModelStage>).detail;
            setBrowserModelStage(stage);
            const progress = store.getState().notifications.queue.find(note => note.id === browserProgressId.current);
            if (!progress) return;
            const lang = store.getState().general.language;
            const text = stage === 'infer' ? LanguageConfig[lang].aiInference.steps.inference
                : (lang === 'zh' ? {download: '下载模型', load: '加载模型', prepare: '下载并加载模型'}
                    : {download: 'Downloading model', load: 'Loading model', prepare: 'Preparing model'})[stage];
            store.dispatch(updateNotificationById(progress.id, {
                ...progress, currentStep: stage === 'infer' ? 2 : 0, stepDescription: text,
            }));
        };
        window.addEventListener(BROWSER_MODEL_STAGE_EVENT, onStage);
        return () => window.removeEventListener(BROWSER_MODEL_STAGE_EVENT, onStage);
    }, []);
    const stageLabel = (language === 'zh' ? {
        download: '下载模型', load: '加载模型', prepare: '下载并加载模型', infer: '推理中',
    } : {
        download: 'Downloading model', load: 'Loading model', prepare: 'Downloading and loading model', infer: 'Running',
    })[browserModelStage];
    const [browserTaskRunning, setBrowserTaskRunning] = useState(false);
    const [retainedInferenceChoices, setRetainedInferenceChoices] = useState<InferenceChoice[]>([]);
    const multiInferenceCancelledRef = useRef(false);
    const pendingModelSwitchesRef = useRef<Map<string, Promise<boolean>>>(new Map());
    // 用于区分智能标注按钮的单击 vs 双击（延迟单击 200ms）
    // 多模型：后端同时保持多个模型在内存，前端下拉展示所有已加载模型
    const [loadedModels, setLoadedModels] = useState<string[]>([]);
    const [activeModelName, setActiveModelName] = useState('');
    // 后端返回的每个模型的 task 类型（detect/segment/classify/pose）
    const [modelTasks, setModelTasks] = useState<Record<string, string>>({});
    // 后端两个 slot 的当前占用
    const [detSlotName, setDetSlotName] = useState<string>('');
    const [segSlotName, setSegSlotName] = useState<string>('');
    // 磁盘上所有模型（/available-models 返回），每类选一个作为内置代表
    const [availableModels, setAvailableModels] = useState<Array<{ name: string; type: string }>>([]);

    // 展示完整文件名（含扩展名），方便用户辨认模型


    const canUsePointPrompt = useMemo(
        () => isDemoMode || loadedModels.some(name => /^(sam2|sam3|sam_|mobile_sam|FastSAM)/i.test(name)),
        [loadedModels]
    );
    const pointPromptActive = smartAnnotationActive && (!isDemoMode || activeModelName === BROWSER_SAM_MODEL);
    const previousPointPromptActive = useRef(false);
    useEffect(() => {
        if (pointPromptActive !== previousPointPromptActive.current) {
            updateActiveLabelViewType(pointPromptActive ? LabelType.POINT : activeLabelType);
            previousPointPromptActive.current = pointPromptActive;
        }
    }, [pointPromptActive, activeLabelType, updateActiveLabelViewType]);
    // 目标跟踪需要 memory-based SAM 家族（SAM 2 / SAM 3），只有它们有跨帧 memory attention
    // SAM 1 / MobileSAM / FastSAM / YOLO-seg 没有 tracking 能力，按钮保持 disabled
    const isTrackingModelLoaded = useMemo(
        () => !isDemoMode && loadedModels.some(name => /^(sam2|sam3)/i.test(name)),
        [loadedModels]
    );

    // 检索按钮：只负责切换 trackingMode，不涉及正/负点逻辑
    const trackingOnClick = useCallback(() => {
        if (!isTrackingModelLoaded) {
            updateActivePopupTypeAction(PopupWindowType.CALL_MODEL);
            return;
        }
        const willActivate = !trackingMode;
        updateTrackingModeStatusAction(willActivate);
        if (willActivate) {
            // 激活检索 → 关闭智能标注和其他互斥模式
            if (smartAnnotationActive) {
                updateSmartAnnotationActiveStatusAction(false);
                updateSamNegativeModeAction(false);
            }
            if (imageDragMode) updateImageDragModeStatusAction(false);
            if (eraserMode) updateEraserModeAction(false);
        }
    }, [isTrackingModelLoaded, trackingMode, smartAnnotationActive, imageDragMode, eraserMode,
        updateTrackingModeStatusAction, updateSmartAnnotationActiveStatusAction, updateSamNegativeModeAction,
        updateImageDragModeStatusAction, updateEraserModeAction, updateActivePopupTypeAction]);

    // 智能标注激活时自动切换到 SAM 模型
    useEffect(() => {
        if (!isDemoMode && smartAnnotationActive) {
            const samModel = loadedModels.find(name => /^(sam2|sam3|sam_|mobile_sam|FastSAM)/i.test(name));
            if (samModel && samModel !== activeModelName) {
                const url = `${getEngineBaseUrl()}/switch-model`;
                fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model: samModel }),
                }).then(r => r.json()).then(() => {
                    setActiveModelName(samModel);
                }).catch(() => { /* Keep the last model state when the engine is unavailable. */ });
            }
        }
    }, [smartAnnotationActive, loadedModels, activeModelName]);

    // 切换模型：调用后端 /switch-model，立即乐观更新；切换成功后强制刷新一次状态
    const fetchModelsRef = useRef<() => void>();
    const initializedRef = useRef(false);
    const switchModel = useCallback((modelName: string): Promise<boolean> => {
        if (isDemoMode) {
            initializedRef.current = true;
            if (modelName === BROWSER_SAM_MODEL) {
                ActiveModel.setSegmentation(modelName);
            } else if (demoInferenceModels.find(entry => entry.name === modelName)?.task === 'detect') {
                selectBrowserDetector(modelName);
            }
            setActiveModelName(modelName);
            return Promise.resolve(true);
        }
        const pendingSwitch = pendingModelSwitchesRef.current.get(modelName);
        if (pendingSwitch) return pendingSwitch;
        if (modelName === detSlotName || modelName === segSlotName) {
            setActiveModelName(modelName);
            return Promise.resolve(true);
        }

        setActiveModelName(modelName); // 乐观更新，轮询不会覆盖
        const url = `${getEngineBaseUrl()}/switch-model`;
        const request = fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: modelName }),
        }).then(r => {
            if (!r.ok) throw new Error(`Switch model failed: HTTP ${r.status}`);
            return r.json();
        }).then(data => {
            if (data.active) setActiveModelName(data.active);
            fetchModelsRef.current?.();
            return true;
        }).catch(() => false).finally(() => {
            pendingModelSwitchesRef.current.delete(modelName);
        });
        pendingModelSwitchesRef.current.set(modelName, request);
        return request;
    }, [detSlotName, segSlotName]);

    const selectDemoModel = useCallback((name: string, negativePoint = false, keepCheckedModels = false) => {
        const useSam = name === BROWSER_SAM_MODEL;
        if (keepCheckedModels) {
            setSelectedModelNames(current => current.includes(name) ? current : [...current, name]);
        } else {
            setUseModelMultiSelect(false);
            setSelectedModelNames([]);
        }
        void switchModel(name);
        updateSmartAnnotationActiveStatusAction(useSam);
        if (useSam) {
            updateEraserModeAction(false);
            updateImageDragModeStatusAction(false);
            updateSamNegativeModeAction(negativePoint);
            updateActiveLabelType(LabelType.ALL);
        }
    }, [switchModel, updateSmartAnnotationActiveStatusAction, updateEraserModeAction, updateImageDragModeStatusAction,
        updateSamNegativeModeAction, updateActiveLabelType]);

    const activatePointPrompt = (negativePoint: boolean) => {
        if (isDemoMode && !pointPromptActive) {
            selectDemoModel(BROWSER_SAM_MODEL, negativePoint, useModelMultiSelect && selectedModelNames.length > 0);
            return;
        }
        updateSamNegativeModeAction(negativePoint);
        if (!pointPromptActive) {
            updateSmartAnnotationActiveStatusAction(true);
            updateActiveLabelType(LabelType.ALL);
            if (trackingMode) updateTrackingModeStatusAction(false);
            if (imageDragMode) updateImageDragModeStatusAction(false);
        }
    };

    const smartAnnotationOnClick = () => {
        if (!canUsePointPrompt) {
            updateActivePopupTypeAction(PopupWindowType.CALL_MODEL);
            return;
        }
        if (pointPromptActive) {
            updateSmartAnnotationActiveStatusAction(false);
            updateSamNegativeModeAction(false);
            updateActiveLabelType(LabelType.ALL);
        } else {
            activatePointPrompt(false);
        }
    };

    // 轮询后端获取已加载模型列表 + 模型类型
    // 注意：health 返回的 "model" 始终是 detection slot，不反映用户的最后选择。
    // activeModelName 仅在首次加载或用户主动切换时设置，轮询不覆盖。
    const loadedModelsRef = useRef<string[]>([]);
    const lastConnectedRef = useRef(false);
    useEffect(() => {
        const fetchModels = (): Promise<boolean> => {
            const baseUrl = getEngineBaseUrl();
            const healthPromise = fetch(`${baseUrl}/health`).then(r => r.json()).then(data => {
                window.dispatchEvent(new CustomEvent('opensight:backend-status', { detail: { connected: true } }));
                if (data.model_tasks) setModelTasks(data.model_tasks);
                setDetSlotName(data.model || '');
                setSegSlotName(data.segmentation_model || '');
                // 同步给非 React 模块（SmartAnnotation / Tracking）用，避免再 fetch 一次
                ActiveModel.setDetection(data.model || '');
                ActiveModel.setSegmentation(data.segmentation_model || '');

                // 初次加载也支持仅有分割模型的训练结果。
                const initialModel = [data.model, data.segmentation_model].find(name => name && name !== 'none');
                if (!initializedRef.current && initialModel) {
                    setActiveModelName(initialModel);
                    initializedRef.current = true;
                }

                // 检测到新模型被加载 → 自动切到新模型
                if (data.loaded_models) {
                    const prev = loadedModelsRef.current;
                    const curr = data.loaded_models as string[];
                    if (!isDemoMode && initializedRef.current) {
                        const newModels = curr.filter(m => !prev.includes(m));
                        if (newModels.length > 0) {
                            setActiveModelName(newModels[newModels.length - 1]);
                        }
                    }
                    loadedModelsRef.current = curr;
                    setLoadedModels(curr);
                }

                if (EditorModel.lastLoadedModelService) {
                    EditorModel.lastLoadedModelService = null;
                }
                return true;
            }).catch(() => {
                window.dispatchEvent(new CustomEvent('opensight:backend-status', { detail: { connected: false } }));
                return false;
            });
            // 磁盘上所有模型（供 slot 被自定义占用时选一个内置代表）
            fetch(`${baseUrl}/available-models`).then(r => r.json()).then(data => {
                if (Array.isArray(data.models)) setAvailableModels(data.models);
            }).catch(() => { /* Keep the last model state when the engine is unavailable. */ });
            return healthPromise;
        };
        fetchModelsRef.current = fetchModels;

        // 自适应轮询：未连接时用短间隔（2s）快速发现刚启动的后端，
        // 一旦连上就退回 30s（v2.6.0 起的节流，避免推理时打满 health 通道）。
        // 切换模型时由 switchModel 主动调 fetchModelsRef 强制刷新，不靠轮询。
        const CONNECTED_INTERVAL = 30000;
        const DISCONNECTED_INTERVAL = 2000;
        let timer: ReturnType<typeof setInterval>;
        const tick = () => {
            if (document.hidden) return;
            const wasConnected = lastConnectedRef.current;
            fetchModels().then((connected) => {
                if (connected !== wasConnected) {
                    lastConnectedRef.current = connected;
                    clearInterval(timer);
                    timer = setInterval(tick, connected ? CONNECTED_INTERVAL : DISCONNECTED_INTERVAL);
                }
            });
        };
        fetchModels().then((connected) => {
            lastConnectedRef.current = connected;
            timer = setInterval(tick, connected ? CONNECTED_INTERVAL : DISCONNECTED_INTERVAL);
        });
        const onModelLoaded = () => fetchModels();
        window.addEventListener('opensight:model-loaded', onModelLoaded);
        return () => {
            clearInterval(timer);
            window.removeEventListener('opensight:model-loaded', onModelLoaded);
        };
    }, []);

    // 点击外部关闭下拉
    useEffect(() => {
        if (!showInferenceMenu) return undefined;
        const handleClickOutside = (e: MouseEvent) => {
            if (inferenceMenuRef.current && !inferenceMenuRef.current.contains(e.target as Node)) {
                setShowInferenceMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showInferenceMenu]);

    // 模型下拉选项（useMemo 避免重复计算）
    const modelDropdownEntries = useMemo<ModelDropdownEntry[]>(() => {
        if (isDemoMode) return demoInferenceModels.map(model => ({
            ...model, displayName: formatDemoModelName(model, language === 'zh'),
            label: formatDemoModelName(model, language === 'zh'),
            group: 'models' as const,
        }));
        const zh = language === 'zh';
        const allBuiltins = [...YOLO_MODEL_FAMILIES, ...SEG_MODEL_FAMILIES].flatMap(f => f.variants);
        const isCustomName = (name: string) => !allBuiltins.includes(name.replace(/\.(pt|onnx)$/i, ''));
        const normalize = (name: string): string =>
            name.endsWith('.pt') || name.endsWith('.onnx') ? name : name + '.pt';
        const toDisplayName = (name: string): string => {
            const base = name.replace(/\.(pt|onnx)$/i, '');
            const family = [...YOLO_MODEL_FAMILIES, ...SEG_MODEL_FAMILIES]
                .find(candidate => candidate.variants.includes(base));
            const owner = family?.name.split('/')[0];
            return owner ? `${owner}/${base}` : name;
        };
        type Cat = 'custom-seg' | 'builtin-seg' | 'custom-det' | 'builtin-det';
        const pickFor = (cat: Cat): string | null => {
            const slotName = cat.endsWith('seg') ? segSlotName : detSlotName;
            if (slotName) {
                const slotIsCustom = isCustomName(slotName);
                const slotMatchesCat = cat.startsWith('custom') ? slotIsCustom : !slotIsCustom;
                if (slotMatchesCat) return slotName;
            }
            if (cat.startsWith('custom')) {
                const expectsSegmentation = cat.endsWith('seg');
                return loadedModels.find(name => {
                    if (!isCustomName(name)) return false;
                    const task = modelTasks[name] || inferModelTaskFromName(name);
                    return expectsSegmentation ? task === 'segment' : task !== 'segment';
                }) || null;
            }
            const found = cat === 'builtin-seg'
                ? availableModels.find(m => m.type === 'segmentation')
                : availableModels.find(m => m.type === 'detection');
            return found ? normalize(found.name) : null;
        };
        const catOrder: Array<{ cat: Cat; label: string }> = [
            { cat: 'custom-det',  label: zh ? '自定义' : 'Custom' },
            { cat: 'custom-seg',  label: zh ? '自定义' : 'Custom' },
            { cat: 'builtin-det', label: zh ? '检测模型' : 'Detection' },
            { cat: 'builtin-seg', label: zh ? '分割模型' : 'Segmentation Model' },
        ];
        const seen = new Set<string>();
        const entries: ModelDropdownEntry[] = [];
        for (const { cat, label } of catOrder) {
            const name = pickFor(cat);
            if (name && !seen.has(name)) {
                seen.add(name);
                entries.push({
                    name,
                    label,
                    displayName: cat.startsWith('custom') ? name : toDisplayName(name),
                    group: cat.startsWith('custom') ? 'custom' : 'models',
                    task: cat.endsWith('seg') ? 'segment' : 'detect',
                });
            }
        }
        return entries;
    }, [language, availableModels, detSlotName, segSlotName, loadedModels, modelTasks]);

    // 模型列表刷新后移除已经不存在的勾选项。
    useEffect(() => {
        setSelectedModelNames(current =>
            current.filter(name => modelDropdownEntries.some(entry => entry.name === name))
        );
    }, [modelDropdownEntries]);

    const availableBaseNames = useMemo(
        () => new Set(availableModels.map(model => model.name.replace(/\.(pt|onnx|mlpackage|mlmodel)$/i, ''))),
        [availableModels]
    );
    const loadedBaseNames = useMemo(
        () => new Set(loadedModels.map(name => name.replace(/\.(pt|onnx|mlpackage|mlmodel)$/i, ''))),
        [loadedModels]
    );
    const loadedFamilyIds = new Set(modelDropdownEntries
        .filter(entry => entry.group === 'models')
        .map(entry => {
            const base = entry.name.replace(/\.(pt|onnx|mlpackage|mlmodel)$/i, '');
            return [...YOLO_MODEL_FAMILIES, ...SEG_MODEL_FAMILIES]
                .find(family => family.variants.includes(base))?.id;
        })
        .filter((id): id is string => !!id));
    const openModelLoader = (family: YOLOModelFamily | null) => {
        prepareModelLoad(family, getEngineBaseUrl());
        setShowInferenceMenu(false);
        updateActivePopupTypeAction(PopupWindowType.LOAD_DETECTION_MODEL);
    };

    const activeModelEntry = modelDropdownEntries.find(e => e.name === activeModelName);
    const effectiveSelectedModelNames = useMemo(() => useModelMultiSelect
        ? selectedModelNames
        : activeModelEntry ? [activeModelEntry.name] : [], [useModelMultiSelect, selectedModelNames, activeModelEntry]);
    const selectedModelEntries = useMemo(() => modelDropdownEntries.filter(
        entry => effectiveSelectedModelNames.includes(entry.name)
    ), [modelDropdownEntries, effectiveSelectedModelNames]);
    const browserRunsOnCurrentImage = isDemoMode && selectedModelEntries.every(entry => entry.task !== 'detect');

    // 当前选中项的显示文本

    const getModelButtonLabel = () => {
        const pointModel = pointPromptActive && isDemoMode
            ? selectedModelEntries.find(entry => entry.name === BROWSER_SAM_MODEL) : undefined;
        const nextModel = pointModel || (useModelMultiSelect ? selectedModelEntries[0] : activeModelEntry);
        return runningModelLabel || (nextModel
        ? (nextModel.group === 'custom' ? `${nextModel.label} (${nextModel.name})` : nextModel.displayName)
            : useModelMultiSelect ? (language === 'zh' ? '请选择模型' : 'Select models')
                : loadedModels.length === 0 ? (language === 'zh' ? '未加载模型' : 'No model') : activeModelName);
    };
    const modelButtonLabel = getModelButtonLabel();


    // 判断当前活跃模型是否为分割类型:
    // 1. 优先使用后端 model_tasks（精确，通过 model.task 属性获取）
    // 2. 回退到统一文件名 token 规则（含日期_SEG_项目_... 模型）
    const isSegModel = useMemo(
        () => {
            const task = modelTasks[activeModelName];
            if (task) return task === 'segment';
            return inferModelTaskFromName(activeModelName) === 'segment';
        },
        [activeModelName, modelTasks]
    );

    // 同步选中模型的任务类型到 Redux，供 pipeline popup 读取
    useEffect(() => {
        const task = modelTasks[activeModelName];
        const resolvedTask: string | null = task
            ? task
            : activeModelName
                ? inferModelTaskFromName(activeModelName)
                : null;
        store.dispatch({ type: 'SET_SELECTED_MODEL_TASK', payload: resolvedTask });
    }, [activeModelName, modelTasks]);

    const runTrackingInference = (activeImageData: ImageData) => {
        const polygons = (activeImageData.labelPolygons || []).filter(p => p.isVisible !== false);
        if (polygons.length === 0) {
            const errNote = NotificationUtil.createErrorNotification({
                header: language === 'zh' ? '检索失败' : 'Retrieval failed',
                description: language === 'zh'
                    ? '当前帧没有可见标注，请先用智能标注创建 seed mask（或取消隐藏已有标注）'
                    : 'No visible annotations on current frame. Create a seed mask first or unhide existing ones.',
            });
            store.dispatch(submitNewNotification(errNote));
            setTimeout(() => store.dispatch(deleteNotificationById(errNote.id)), 5000);
            return;
        }

        const range = getTimelineRange();
        const activeVideo = store.getState().video?.activeVideo;
        const currentFrame = activeVideo?.currentFrame ?? LabelsSelector.getActiveImageIndex();

        // 提取 polygon vertices → [x,y][][]
        const maskPolygons: [number, number][][] = polygons.map(p =>
            p.vertices.map(v => [v.x, v.y] as [number, number])
        );

        const rangeStart = range ? range.startFrame : 0;
        const rangeEnd = range ? range.endFrame : imagesData.length - 1;
        const sessionId = activeVideo?.sessionId || '';
        const modelName = activeModelName;

        // 自动判断方向：seed 帧离选区末端更近时反向检索
        const distToStart = Math.abs(currentFrame - rangeStart);
        const distToEnd = Math.abs(currentFrame - rangeEnd);
        const reverse = distToEnd < distToStart;

        // 反向：从 seed 帧往前走到选区起点；正向：从 seed 帧往后走到选区终点
        const startFrame = reverse ? rangeStart : currentFrame;
        const endFrame = reverse ? currentFrame : rangeEnd;

        // 尝试从第一个 polygon 的 labelId 获取 className
        const labels = store.getState().labels.labels;
        const firstLabelId = polygons[0]?.labelId;
        const labelName = labels.find(l => l.id === firstLabelId);
        const className = labelName?.name || 'retrieved';

        ObjectTrackingActions.startRetrieval({
            sessionId,
            startFrameIdx: startFrame,
            endFrameIdx: endFrame,
            maskPolygons,
            modelName,
            className,
            reverse,
        });
        return;
    };

    const executeInferencePlan = async (
        inferencePlan: Array<{ name: string; task: string }>, targets: ImageData[],
        isBatchMode: boolean, forceSerial = false,
        modelOffset = 0, planModelCount = inferencePlan.length,
    ) => {
        const detectionModelCount = inferencePlan.filter(entry => entry.task === 'detect').length;
        const segmentationModelCount = inferencePlan.filter(entry => entry.task === 'segment').length;

        for (const [index, entry] of inferencePlan.entries()) {
            if (multiInferenceCancelledRef.current) break;

            const model = modelDropdownEntries.find(candidate => candidate.name === entry.name);
            setRunningModelLabel(model ? `${model.label} (${entry.name})` : entry.name);
            updateFullImageInferenceStatus(true);
            const modelReady = await switchModel(entry.name);
            if (!modelReady) {
                updateFullImageInferenceStatus(false);
                continue;
            }
            if (multiInferenceCancelledRef.current) {
                updateFullImageInferenceStatus(false);
                break;
            }

            if (entry.task === 'segment') {
                await AISegmentationActions.segmentBatch(
                    targets,
                    isBatchMode && segmentationModelCount === 1,
                    modelOffset + index + 1, planModelCount,
                );
            } else {
                // 单模型单帧沿用原来的轻量回调路径；多模型单帧改走可等待的
                // detectBatch(false)，确保检测完成后再开始下一项推理。
                if (inferencePlan.length === 1 && !isBatchMode && !forceSerial) {
                    AIDetectionActions.detectObjects(targets[0], modelOffset + index + 1, planModelCount);
                } else {
                    await AIDetectionActions.detectBatch(
                        targets,
                        isBatchMode && detectionModelCount === 1,
                        modelOffset + index + 1, planModelCount,
                    );
                }
            }
        }
    };

    const ocrRequest = useRef<AbortController | null>(null);

    const runBrowserOcr = useCallback(async (activeImageData: ImageData,
        modelIndex?: number, modelCount?: number) => {
        const controller = new AbortController();
        ocrRequest.current = controller;
        updateFullImageInferenceStatus(true);
        const note = NotificationUtil.createInferenceProgressNotification({
            inferenceModel: 'PP-OCRv5 Mobile', inferenceTask: 'ocr', modelIndex, modelCount,
        });
        store.dispatch(submitNewNotification(note));
        controller.signal.addEventListener('abort', () => {
            if (ocrRequest.current === controller) {
                ocrRequest.current = null;
                updateFullImageInferenceStatus(false);
                store.dispatch(deleteNotificationById(note.id));
                store.dispatch(submitNewNotification(NotificationUtil.createInferenceResultNotification(
                    'cancelled', language === 'zh' ? '文字识别' : 'Text recognition')));
            }
        }, {once: true});
        try {
            const count = await recognizeCurrentImage(activeImageData, controller.signal);
            if (!controller.signal.aborted) {
                store.dispatch(submitNewNotification(NotificationUtil.createInferenceResultNotification(
                    'completed', language === 'zh' ? `识别到 ${count} 个文字区域` : `${count} text regions found`)));
            }
        } catch (error) {
            if (!controller.signal.aborted) store.dispatch(submitNewNotification(NotificationUtil.createInferenceResultNotification(
                'failed', error instanceof Error ? error.message : String(error))));
        } finally {
            if (ocrRequest.current === controller) {
                ocrRequest.current = null;
                updateFullImageInferenceStatus(false);
                store.dispatch(deleteNotificationById(note.id));
            }
        }
    }, [language, updateFullImageInferenceStatus]);

    const runSelectedBrowserTask = useCallback(async (activeImageData: ImageData, modelName: string,
        modelIndex?: number, modelCount?: number) => {
        setBrowserTaskRunning(true);
        updateFullImageInferenceStatus(true);
        const model = demoInferenceModels.find(entry => entry.name === modelName);
        const note = NotificationUtil.createInferenceProgressNotification({
            inferenceModel: model?.displayName.replace(/^(ultralytics|Meta)\//, ''),
            inferenceTask: model?.task, modelIndex, modelCount,
        });
        browserProgressId.current = note.id;
        store.dispatch(submitNewNotification(note));
        try {
            const outcome = await runBrowserTask(activeImageData, modelName);
            onBrowserTaskOutcome?.(activeImageData.id, outcome);
            store.dispatch(submitNewNotification(NotificationUtil.createInferenceResultNotification(
                'completed', outcome.detail)));
        } catch (error) {
            store.dispatch(submitNewNotification(NotificationUtil.createInferenceResultNotification(
                'failed', error instanceof Error ? error.message : String(error))));
        } finally {
            browserProgressId.current = null;
            setBrowserTaskRunning(false);
            updateFullImageInferenceStatus(false);
            store.dispatch(deleteNotificationById(note.id));
        }
    }, [language, onBrowserTaskOutcome, updateFullImageInferenceStatus]);

    // eslint-disable-next-line complexity
    const runInference = useCallback(async () => {
        setShowInferenceMenu(false);
        if (isFullImageInferenceInProgress || browserPlanRunning.current) {
            console.log('[Infer] skip: inference already in progress');
            return;
        }

        const activeImageData = LabelsSelector.getActiveImageData();
        if (!activeImageData) {
            console.log('[Infer] skip: no active image data');
            return;
        }
        multiInferenceCancelledRef.current = false;
        console.log('[Infer] entry', {
            isSegModel,
            smartAnnotationActive,
            trackingMode,
            activeModelName,
            selectedModels: selectedModelEntries.map(entry => entry.name),
            hasImage: !!activeImageData,
            imageId: activeImageData.id,
        });

        if (isDemoMode) {
            browserPlanRunning.current = true;
            onBrowserTaskOutcome?.(activeImageData.id, null);
            try {
                for (const [index, entry] of selectedModelEntries.entries()) {
                    if (multiInferenceCancelledRef.current ||
                        LabelsSelector.getActiveImageData()?.id !== activeImageData.id) break;
                    setBrowserModelStage(null);
                    setRunningModelLabel(entry.displayName);
                    if (entry.name === BROWSER_SAM_MODEL) {
                        if (SmartAnnotationActions.getPromptRects(activeImageData).length === 0) {
                            store.dispatch(submitNewNotification(NotificationUtil.createWarningNotification({
                                header: language === 'zh' ? 'SAM 需要提示点' : 'SAM needs a prompt point',
                                description: language === 'zh' ? '请用点工具点选目标后再推理。' : 'Use the point tool to select a target first.',
                            })));
                            continue;
                        }
                        await switchModel(entry.name);
                        await SmartAnnotationActions.runAllPrompts(index + 1, selectedModelEntries.length);
                    } else if (entry.task === 'ocr') {
                        await runBrowserOcr(activeImageData, index + 1, selectedModelEntries.length);
                    } else if (entry.task === 'detect') {
                        const {isBatchMode, targets} = getInferenceTargets(imagesData, activeImageData, getTimelineRange());
                        if (targets.length) await executeInferencePlan(
                            [entry], targets, isBatchMode, true, index, selectedModelEntries.length);
                    } else {
                        await runSelectedBrowserTask(activeImageData, entry.name, index + 1, selectedModelEntries.length);
                    }
                }
            } finally {
                browserPlanRunning.current = false;
                setBrowserModelStage(null);
                setRunningModelLabel('');
            }
            return;
        }

        if (smartAnnotationActive) {
            if (SmartAnnotationActions.getPromptRects(activeImageData).length > 0) {
                void SmartAnnotationActions.runAllPrompts();
            }
            return;
        }

        // ── 检索模式：用当前帧的 polygon 作为 seed mask 跨帧跟踪 ──
        if (trackingMode) {
            runTrackingInference(activeImageData);
            return;
        }

        // ── 正常推理模式 ──
        // 多选模式按菜单顺序串行执行（检测 → 推理），避免两个批任务争抢全局进度状态。
        const inferencePlan = useModelMultiSelect
            ? selectedModelEntries
            : [{
                name: activeModelName,
                task: isSegModel ? 'segment' as const : 'detect' as const,
            }];
        try {
            if (hasInference(inferencePlan)) {
                const {isBatchMode, targets} = getInferenceTargets(imagesData, activeImageData, getTimelineRange());
                if (targets.length === 0) return;
                await executeInferencePlan(inferencePlan, targets, isBatchMode);
            }
        } finally {
            setRunningModelLabel('');
        }
    }, [
        imagesData,
        isFullImageInferenceInProgress,
        updateFullImageInferenceStatus,
        isSegModel,
        isDemoMode,
        runBrowserOcr,
        runSelectedBrowserTask,
        onBrowserTaskOutcome,
        updateActivePopupTypeAction,
        smartAnnotationActive,
        trackingMode,
        language,
        activeModelName,
        selectedModelEntries,
        modelDropdownEntries,
        switchModel,
        useModelMultiSelect,
    ]);

    const renderDrawingTools = (groupRef?: React.Ref<HTMLDivElement>) => (
        <div className='ButtonWrapper DrawingToolsWrapper' ref={groupRef}>
            {getButtonWithTooltip(
                'cross-hair',
                language === 'zh'
                    ? (crossHairVisible ? '关闭十字线辅助' : '打开十字线辅助')
                    : (crossHairVisible ? 'Hide crosshair guide' : 'Show crosshair guide'),
                'ico/cross-hair.png',
                'cross-hair',
                crossHairVisible,
                undefined,
                () => {
                    updateCrossHairVisibleAction(!crossHairVisible);
                    EditorActions.fullRender();
                },
            )}
            {
                getButtonWithTooltip(
                    'smart-annotation',
                    getSmartAnnotationTooltip(pointPromptActive, samNegativeMode, language, canUsePointPrompt),
                    'ico/point.png',
                    'smart-annotation',
                    pointPromptActive && !eraserMode,
                    undefined,
                    smartAnnotationOnClick,
                    false,
                    undefined,
                    undefined,
                )
            }
            {
                getButtonWithTooltip(
                    'tool-rect',
                    currentTexts.labelTypes?.toolRect || '绘制矩形框',
                    'ico/rectangle.png',
                    'tool-rect',
                    !smartAnnotationActive && !eraserMode && activeLabelType === LabelType.RECT,
                    undefined,
                    () => onToolClick(LabelType.RECT)
                )
            }
            {/* Point and Line tools hidden
                {
                    getButtonWithTooltip(
                        'tool-point',
                        currentTexts.labelTypes?.point || '点',
                        'ico/point.png',
                        'tool-point',
                        activeLabelType === LabelType.POINT,
                        undefined,
                        () => onToolClick(LabelType.POINT)
                    )
                }
                {
                    getButtonWithTooltip(
                        'tool-line',
                        currentTexts.labelTypes?.line || '线条',
                        'ico/line.png',
                        'tool-line',
                        activeLabelType === LabelType.LINE,
                        undefined,
                        () => onToolClick(LabelType.LINE)
                    )
                }
                */}
            {
                getButtonWithTooltip(
                    'tool-polygon',
                    currentTexts.labelTypes?.toolPolygon || '绘制多边形',
                    'ico/polygon.png',
                    'tool-polygon',
                    !smartAnnotationActive && !eraserMode && activeLabelType === LabelType.POLYGON,
                    undefined,
                    () => onToolClick(LabelType.POLYGON)
                )
            }
        </div>
    );

    useEffect(() => {
        if (!isDemoMode) return undefined;
        const onModelSelected = (event: Event) => {
            const model = demoInferenceModels.find(entry => entry.name === (event as CustomEvent<string>).detail);
            if (model) selectDemoModel(model.name);
        };
        window.addEventListener(DEMO_MODEL_SELECTED, onModelSelected);
        return () => window.removeEventListener(DEMO_MODEL_SELECTED, onModelSelected);
    }, [selectDemoModel]);

    const toggleModel = (name: string) => {
        setUseModelMultiSelect(true);
        const next = effectiveSelectedModelNames.includes(name)
            ? effectiveSelectedModelNames.filter(selected => selected !== name)
            : [...effectiveSelectedModelNames, name];
        setSelectedModelNames(next);
        if (isDemoMode) {
            if (next.length === 1) void switchModel(next[0]);
        } else if (next.includes(name)) {
            void switchModel(name);
        }
    };

    const renderModelRow = (e: (typeof modelDropdownEntries)[number]) => {
        const isChecked = effectiveSelectedModelNames.includes(e.name);
        return (
            <label
                key={e.name}
                className="InferenceMenuRow"
                data-selected={isChecked}
            >
                <input type='checkbox' aria-label={e.displayName} checked={isChecked} onChange={() => toggleModel(e.name)}/>
                {e.displayName}
            </label>
        );
    };

    const gearIcon = (
        <svg width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='currentColor'
             strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'
             aria-hidden='true' style={{ flex: 'none' }}>
            <circle cx='12' cy='12' r='3'/>
            <path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'/>
        </svg>
    );

    const renderLoaderRow = (key: string, family: YOLOModelFamily | null,
                             label: React.ReactNode, disabled = false) => (
        <div key={key} className={`InferenceMenuRow${disabled ? ' disabled' : ''}`}
             style={disabled ? { opacity: 0.4 } : undefined}
             onClick={() => { if (!disabled) openModelLoader(family); }}>
            {gearIcon}
            {label}
        </div>
    );

    const renderFamilyCatalogRow = (family: YOLOModelFamily) => {
        const downloaded = family.variants.filter(variant => availableBaseNames.has(variant)).length;
        const active = family.variants.filter(variant => loadedBaseNames.has(variant));
        return renderLoaderRow(family.id, family, <>
            {family.name}
            {downloaded > 0 && <span style={{ opacity: 0.7 }}> ({downloaded}/{family.variants.length})</span>}
            {active.map(variant => (
                <span key={variant} style={{ marginLeft: 'auto', color: '#4da6ff', fontSize: 10 }}>✓ {variant}</span>
            ))}
        </>);
    };

    const inferenceDisabled = inferenceUnavailable(imagesData.length === 0, useModelMultiSelect,
        selectedModelEntries.length === 0);

    const builtinModelCount = new Set([
        ...[...YOLO_MODEL_FAMILIES, ...SEG_MODEL_FAMILIES].flatMap(family => family.variants),
        ...modelDropdownEntries.map(entry => entry.name.replace(/\.(pt|onnx|mlpackage|mlmodel)$/i, '')),
    ]).size;

    const hasSelectedModel = effectiveSelectedModelNames.length > 0;
    const hasBuiltinSelection = hasSelectedModel;
    const hasDetectionSelected = modelDropdownEntries.some(e => e.group === 'models' && e.task === 'detect'
        && effectiveSelectedModelNames.includes(e.name));
    const hasSegmentationSelected = modelDropdownEntries.some(e => e.group === 'models' && e.task === 'segment'
        && effectiveSelectedModelNames.includes(e.name));
    const openWhen = (condition: boolean): true | undefined => condition ? true : undefined;
    const selectedInferenceChoices = useMemo<InferenceChoice[]>(() => [
        ...selectedModelEntries.map(entry => ({id: `model:${entry.name}`, label: entry.displayName, kind: 'model' as const, name: entry.name})),
    ], [selectedModelEntries]);

    useEffect(() => {
        setRetainedInferenceChoices(previous => {
            if (!showInferenceMenu) return previous.length ? [] : previous;
            const next = [...new Map([...previous, ...selectedInferenceChoices].map(choice => [choice.id, choice])).values()];
            return next.length === previous.length && next.every((choice, index) => choice === previous[index]) ? previous : next;
        });
    }, [showInferenceMenu, selectedInferenceChoices]);

    const toggleInferenceChoice = (choice: InferenceChoice) => {
        toggleModel(choice.name);
    };

    const summaryChoices = [...new Map([...retainedInferenceChoices, ...selectedInferenceChoices].map(choice => [choice.id, choice])).values()];

    // eslint-disable-next-line complexity
    const renderInferenceChoices = () => isDemoMode ? (
        <>
            <details open>
                <summary>{language === 'zh' ? '已选模型' : 'Selected models'} ({selectedInferenceChoices.length})</summary>
                {summaryChoices.length > 0 ? summaryChoices.map(choice => {
                    const checked = selectedInferenceChoices.some(selected => selected.id === choice.id);
                    return <label key={choice.id} className='InferenceMenuRow' data-selected={checked}>
                        <input type='checkbox' checked={checked} onChange={() => toggleInferenceChoice(choice)}/>
                        {choice.label}
                    </label>;
                }) : <div className='InferenceMenuStatus'>{language === 'zh' ? '暂未选择模型' : 'No models selected'}</div>}
            </details>
            <details open>
                <summary>{language === 'zh' ? '内置模型' : 'Built-in models'} ({modelDropdownEntries.length})</summary>
                <details open><summary>Ultralytics</summary>
                    {modelDropdownEntries.filter(entry => entry.name.startsWith('yolo26')).map(renderModelRow)}
                </details>
                <details open><summary>Meta</summary>
                    {modelDropdownEntries.filter(entry => entry.name === BROWSER_SAM_MODEL).map(renderModelRow)}
                </details>
                <details open><summary>Baidu</summary>
                    {modelDropdownEntries.filter(entry => entry.task === 'ocr').map(renderModelRow)}
                </details>
            </details>
            <div className='InferenceMenuStatus'>{language === 'zh'
                ? '首次推理需下载模型；SAM 量化权重约 106 MB。选择 SAM 后请点选目标，再点推理。'
                : 'Models download on first use; quantized SAM weights are about 106 MB. Select SAM, click the target, then run inference.'}</div>
        </>
    ) : (
        <>
            <details open>
                <summary>{language === 'zh' ? '已选模型' : 'Selected models'} ({selectedInferenceChoices.length})</summary>
                {summaryChoices.length > 0
                    ? summaryChoices.map(choice => {
                        const checked = selectedInferenceChoices.some(selected => selected.id === choice.id);
                        return <label key={choice.id} className='InferenceMenuRow' data-selected={checked}>
                            <input type='checkbox' checked={checked}
                                onChange={() => toggleInferenceChoice(choice)}/>
                            {choice.label}
                        </label>;
                    })
                    : <div className='InferenceMenuStatus'>{language === 'zh' ? '暂未选择模型' : 'No models selected'}</div>}
            </details>
            <details open={openWhen(hasBuiltinSelection)}>
                <summary>{language === 'zh' ? '内置模型' : 'Built-in models'} ({builtinModelCount})</summary>
                <details open={openWhen(hasSelectedModel)}>
                    <summary>{language === 'zh' ? '开源模型' : 'Open-source models'}</summary>
                    <details open={openWhen(hasDetectionSelected)}>
                        <summary>{language === 'zh' ? '检测模型' : 'Detection models'}</summary>
                        {modelDropdownEntries.filter(e => e.group === 'models' && e.task === 'detect').map(renderModelRow)}
                        {YOLO_MODEL_FAMILIES.filter(family => !loadedFamilyIds.has(family.id)).map(renderFamilyCatalogRow)}
                    </details>
                    <details open={openWhen(hasSegmentationSelected)}>
                        <summary>{language === 'zh' ? '分割模型' : 'Segmentation models'}</summary>
                        {modelDropdownEntries.filter(e => e.group === 'models' && e.task === 'segment').map(renderModelRow)}
                        {SEG_MODEL_FAMILIES.filter(family => !loadedFamilyIds.has(family.id)).map(renderFamilyCatalogRow)}
                    </details>
                </details>
            </details>
        </>
    );

    const getInferenceButtonLabel = () => {
        const label = trackingMode
            ? (language === 'zh' ? '检索' : 'Retrieve')
            : (language === 'zh' ? '推理' : 'Infer');
        if (browserRunsOnCurrentImage && selectedModelEntries.length) return `${label} x1`;
        if (timelineRange) {
            const rangeCount = timelineRange.endFrame - timelineRange.startFrame + 1;
            return `${label} x${rangeCount}`;
        }
        const selected = imagesData.filter((img: ImageData) => img.isSelected);
        const count = selected.length > 0 ? selected.length : imagesData.length > 0 ? 1 : 0;
        return `${label} x${count}`;
    };

    const getInferenceButtonText = () => {
        if (browserPlanRunning.current && (!isFullImageInferenceInProgress || browserTaskRunning)) {
            return stageLabel || (language === 'zh' ? '准备推理' : 'Preparing');
        }
        if (isFullImageInferenceInProgress) return language === 'zh' ? '停止' : 'Stop';
        return getInferenceButtonLabel();
    };

    const renderInferenceButton = () => (
        <button
            data-action='run-inference'
            disabled={inferenceDisabled || browserTaskRunning || (browserPlanRunning.current && !isFullImageInferenceInProgress)}
            title={stageLabel ? `${runningModelLabel} · ${stageLabel}` : undefined}
            onClick={() => {
                if (browserTaskRunning) return;
                if (isFullImageInferenceInProgress) {
                    multiInferenceCancelledRef.current = true;
                    ocrRequest.current?.abort();
                    updateFullImageInferenceStatus(false);
                } else {
                    void runInference();
                }
            }}
            style={{
                background: isFullImageInferenceInProgress && !browserTaskRunning ? '#c62828' : '#333',
                color: inferenceDisabled
                    ? '#666'
                    : isFullImageInferenceInProgress ? '#fff' : '#ccc',
                border: '1px solid #555',
                borderRadius: 4,
                height: 22,
                lineHeight: '16px',
                padding: '0 10px',
                fontSize: 11,
                cursor: inferenceDisabled || browserTaskRunning
                    ? 'not-allowed'
                    : 'pointer',
                whiteSpace: 'nowrap',
                boxSizing: 'border-box',
            }}
        >
            {getInferenceButtonText()}
        </button>
    );

    useEffect(() => {
        if (!showInferenceMenu) return undefined;
        const anchor = inferenceMenuRef.current;
        const menu = anchor?.querySelector<HTMLElement>('.InferenceModelMenu');
        if (!menu) return undefined;
        const fitViewport = () => {
            const anchorRect = anchor.getBoundingClientRect();
            const right = document.documentElement.clientWidth - 8;
            menu.style.left = `${Math.max(8 - anchorRect.left, Math.min(0, right - anchorRect.left - menu.offsetWidth))}px`;
            menu.style.maxHeight = `${Math.max(160, window.innerHeight - anchorRect.bottom - 10)}px`;
        };
        fitViewport();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitViewport) : null;
        observer?.observe(menu);
        observer?.observe(anchor);
        window.addEventListener('resize', fitViewport);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', fitViewport);
        };
    }, [showInferenceMenu]);

    const renderModelSelector = () => (
        <div ref={inferenceMenuRef} style={{
            position: 'relative', display: 'flex', alignItems: 'center',
            width: 186, maxWidth: '100%', minWidth: 0,
        }}>
            <button
                title={modelButtonLabel}
                data-action='select-inference-model'
                disabled={isFullImageInferenceInProgress || browserPlanRunning.current}
                onClick={() => setShowInferenceMenu(v => !v)}
                style={{
                    background: '#333',
                    color: imagesData.length === 0 ? '#666' : '#ccc',
                    border: '1px solid #555',
                    borderRadius: 4,
                    fontSize: 11,
                    height: 22,
                    lineHeight: '16px',
                    padding: '0 20px 0 6px',
                    cursor: 'default',
                    outline: 'none',
                    width: '100%',
                    minWidth: 92,
                    maxWidth: 186,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    position: 'relative',
                    textAlign: 'left',
                    boxSizing: 'border-box',
                }}
            >
                {modelButtonLabel}
                <span style={{ position: 'absolute', right: 5, top: '50%', transform: 'translateY(-50%)', fontSize: 9, pointerEvents: 'none' }}>▼</span>
            </button>
            {showInferenceMenu && (
                <div className="InferenceModelMenu" style={{
                    position: 'absolute',
                    top: 'calc(100% + 2px)',
                    left: 0,
                    zIndex: 9999,
                    background: '#2a2a2a',
                    border: '1px solid #555',
                    borderRadius: 4,
                    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                    overflow: 'auto',
                }}>
                    {renderInferenceChoices()}
                </div>
            )}
        </div>
    );

    const annotationToolButtons = useMemo(() => {
        if (imagesData.length === 0) return null;
        const activeImageData = LabelsSelector.getActiveImageData();
        const hasAnyLabel = imagesData.length > 0 && (
            imageHasLabels(activeImageData)
        );

        return <>
            {hasAnyLabel && getButtonWithTooltip(
                'eraser',
                language === 'zh'
                    ? (eraserFineMode ? '局部擦除' : '整体擦除')
                    : (eraserFineMode ? 'Local erase' : 'Whole erase'),
                eraserFineMode ? 'ico/eraser.png' : 'ico/eraser-fine.png',
                'eraser',
                eraserMode,
                undefined,
                eraserOnClick
            )}
            {isTrackingModelLoaded && getButtonWithTooltip(
                'object-tracking',
                language === 'zh' ? '检索' : 'Retrieve',
                'ico/tracking.png',
                'object-tracking',
                trackingMode && !eraserMode,
                undefined,
                trackingOnClick,
            )}
        </>;
    }, [imagesData, activeImageIndex, isTrackingModelLoaded, trackingOnClick, trackingMode, currentTexts, eraserMode, eraserFineMode, eraserOnClick, language]);

    const renderZoomGroup = (groupRef?: React.Ref<HTMLDivElement>) => (
        <div className='ButtonWrapper' ref={groupRef}>
            {
                getButtonWithTooltip(
                    'zoom-in',
                    currentTexts.editorTopNavBar.zoomIn,
                    'ico/zoom-in.png',
                    'zoom-in',
                    false,
                    undefined,
                    () => ViewPortActions.zoomIn()
                )
            }
            {
                getButtonWithTooltip(
                    'zoom-out',
                    currentTexts.editorTopNavBar.zoomOut,
                    'ico/zoom-out.png',
                    'zoom-out',
                    false,
                    undefined,
                    () => ViewPortActions.zoomOut()
                )
            }
            {
                getButtonWithTooltip(
                    'zoom-max',
                    currentTexts.editorTopNavBar.maxZoom,
                    'ico/zoom-max.png',
                    'zoom-max',
                    false,
                    undefined,
                    () => ViewPortActions.setOneForOneZoom()
                )
            }
            {
                getButtonWithTooltip(
                    'zoom-fit',
                    currentTexts.editorTopNavBar.fitImage,
                    'ico/zoom-fit.png',
                    'zoom-fit',
                    false,
                    undefined,
                    () => ViewPortActions.setDefaultZoom()
                )
            }
        </div>
    );

    const renderAnnotationTools = (groupRef?: React.Ref<HTMLDivElement>) => (
        <div className='ButtonWrapper' ref={groupRef}>
            {(() => {
                const {anyVisible, isDisabled, icon} = getLabelToggleState(imagesData.length, imageAIStates);
                return getButtonWithTooltip(
                    'toggle-ai-labels',
                    anyVisible ? '隐藏标签' : '显示标签',
                    icon,
                    'toggle-ai-labels',
                    !isDisabled && anyVisible,
                    undefined,
                    isDisabled ? undefined : toggleAILabelsOnClick,
                    isDisabled
                );
            })()}
            {annotationToolButtons}
        </div>
    );

    const renderAcceptReject = (groupRef?: React.Ref<HTMLDivElement>) => withAI ? (
        <div className='ButtonWrapper' ref={groupRef}>
            {
                getButtonWithTooltip(
                    'accept-all',
                    currentTexts.editorTopNavBar.acceptAllDetections,
                    'ico/accept-all.png',
                    'accept-all',
                    false,
                    undefined,
                    () => AIActions.acceptAllSuggestedLabels(LabelsSelector.getActiveImageData())
                )
            }
            {
                getButtonWithTooltip(
                    'reject-all',
                    currentTexts.editorTopNavBar.rejectAllDetections,
                    'ico/reject-all.png',
                    'reject-all',
                    false,
                    undefined,
                    () => AIActions.rejectAllSuggestedLabels(LabelsSelector.getActiveImageData())
                )
            }
        </div>
    ) : null;

    const bindGroupRef = (key: ToolbarGroupKey) => (el: HTMLDivElement | null) => {
        toolbarGroupRefs.current[key] = el;
    };

    const renderToolbarOverflow = () => collapsedToolbarGroups.length === 0 ? null : (
        <div className='ToolbarOverflow' ref={toolbarOverflowRef}>
            <button
                type='button'
                className='ToolbarOverflowButton'
                aria-label={language === 'zh' ? '更多工具' : 'More tools'}
                title={language === 'zh' ? '更多工具' : 'More tools'}
                aria-expanded={toolbarOverflowOpen}
                onClick={() => setToolbarOverflowOpen(open => !open)}
            >
                <span aria-hidden='true'>···</span>
            </button>
            {toolbarOverflowOpen && (
                <div
                    className='ToolbarOverflowMenu'
                    onClick={() => setToolbarOverflowOpen(false)}
                >
                    {collapsedToolbarGroups.includes('accept-reject') && renderAcceptReject()}
                    {collapsedToolbarGroups.includes('zoom') && renderZoomGroup()}
                    {collapsedToolbarGroups.includes('drawing-tools') && renderDrawingTools()}
                    {collapsedToolbarGroups.includes('annotation-tools') && renderAnnotationTools()}
                </div>
            )}
        </div>
    );

    const renderToolbarContent = () => (
        <>
            {renderToolbarOverflow()}
            {!collapsedToolbarGroups.includes('zoom') && renderZoomGroup(bindGroupRef('zoom'))}
            {!collapsedToolbarGroups.includes('drawing-tools') && renderDrawingTools(bindGroupRef('drawing-tools'))}
            {!collapsedToolbarGroups.includes('annotation-tools') && renderAnnotationTools(bindGroupRef('annotation-tools'))}
            <div className='ToolbarRightGroup' ref={toolbarRightRef}>
                {renderModelSelector()}
                {renderInferenceButton()}
            </div>
            {!collapsedToolbarGroups.includes('accept-reject') && renderAcceptReject(bindGroupRef('accept-reject'))}
        </>
    );

    return (
        <div className={getClassName()} ref={toolbarRef}>
            {renderToolbarContent()}
        </div>
    );
});

const mapDispatchToProps = {
    updateImageDragModeStatusAction: updateImageDragModeStatus,
    updateSmartAnnotationActiveStatusAction: updateSmartAnnotationActiveStatus,
    updateCrossHairVisibleAction: updateCrossHairVisible,
    updateTrackingModeStatusAction: updateTrackingModeStatus,
    updateActivePopupTypeAction: updateActivePopupType,
    updateFullImageInferenceStatus: updateFullImageInferenceStatusAction,
    toggleImageAILabelsVisibility: toggleImageAILabelsVisibilityAction,
    toggleImageSegmentationLabelsVisibility: toggleImageSegmentationLabelsVisibilityAction,
    addInferenceHistory: addInferenceHistoryAction,
    updateActiveLabelType: updateActiveLabelTypeAction,
    updateActiveLabelViewType: updateActiveLabelViewTypeAction,
    updateEraserModeAction: updateEraserMode,
    updateSamNegativeModeAction: updateSamNegativeMode,
};

const mapStateToProps = (state: AppState) => ({
    activeContext: state.general.activeContext,
    imageDragMode: state.general.imageDragMode,
    smartAnnotationActive: state.general.smartAnnotationActive,
    crossHairVisible: state.general.crossHairVisible,
    samNegativeMode: state.general.samNegativeMode ?? false,
    trackingMode: !isDemoMode && (state.general.trackingMode ?? false),
    eraserMode: state.general.eraserMode ?? false,
    eraserFineMode: state.general.eraserFineMode ?? false,
    isFullImageInferenceInProgress: state.ai.isFullImageInferenceInProgress,
    imageAIStates: state.ai.imageAIStates,
    activeLabelType: state.labels.activeLabelType,
    language: state.general.language,
    isAIDisabled: state.ai.isAIDisabled,
    activeImageIndex: state.labels.activeImageIndex,
    imagesData: state.labels.imagesData,
    hasDetectionModel: AIModelsSelector.hasModelsOfType(state, 'core') || DetectionAPIDetector.isEnabled(),
    hasExtensionEngine: AIModelsSelector.hasModelsOfType(state, 'extension'),
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(EditorTopNavigationBar);
