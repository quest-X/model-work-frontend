import React from 'react';
import {ISize} from '../../../interfaces/ISize';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {ImageData} from '../../../store/labels/types';
import {QueueItem} from '../../../store/queue/types';
import VideoEditor from '../VideoEditor/VideoEditor';
import type {ComparisonPane} from '../VideoEditor/VideoEditor';
import Editor from '../Editor/Editor';
import EditorBottomNavigationBar from '../EditorBottomNavigationBar/EditorBottomNavigationBar';
import {VideoImportProgress} from './EditorFileImport';
import {BrowserTaskOutcome, createDepthPreview} from '../../../logic/actions/BrowserTaskActions';
import {EditorModel} from '../../../staticModels/EditorModel';
import {ViewPortActions} from '../../../logic/actions/ViewPortActions';
import {EditorActions} from '../../../logic/actions/EditorActions';
import {ViewPointSettings} from '../../../settings/ViewPointSettings';

interface Props {
    activeQueueItem: QueueItem | null;
    language: Language;
    isVideoMode: boolean;
    imageData: ImageData | null;
    totalImageCount: number;
    size: ISize;
    videoProcessing: VideoImportProgress | null;
    isDragActive: boolean;
    openFileDialog: () => void;
    browserTaskOutcome?: BrowserTaskOutcome | null;
    browserTaskOutcomes?: BrowserTaskOutcome[] | null;
    selectedBrowserResult?: number;
    onSelectBrowserResult?: (index: number) => void;
    onCloseBrowserTaskOutcome?: () => void;
    videoDepthOpen?: boolean;
    onCloseVideoDepth?: () => void;
}

function BrowserTaskResultPane({props, frameIndex}: {props: Props; frameIndex?: number}) {
    const {language, isVideoMode, browserTaskOutcome, onCloseBrowserTaskOutcome,
        browserTaskOutcomes, selectedBrowserResult, onSelectBrowserResult} = props;
    const [position, setPosition] = React.useState<{u: number; v: number} | null>(null);
    if (!browserTaskOutcome?.preview && frameIndex === undefined) return null;
    const depth = browserTaskOutcome?.depth;
    const isDepth = frameIndex !== undefined || Boolean(depth);
    const zh = language === Language.CHINESE;
    const title = isDepth ? (zh ? '深度估计' : 'Depth estimation') : browserTaskOutcome?.title;
    const move = ({currentTarget: image, clientX, clientY}: React.PointerEvent<HTMLImageElement>) => {
        if (!image.naturalWidth || !image.naturalHeight) return;
        const box = image.getBoundingClientRect();
        const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
        const width = image.naturalWidth * scale;
        const height = image.naturalHeight * scale;
        const u = (clientX - box.left - (box.width - width) / 2) / width;
        const v = (clientY - box.top - (box.height - height) / 2) / height;
        setPosition(u >= 0 && u < 1 && v >= 0 && v < 1 ? {u, v} : null);
    };
    const coordinate = depth && position && {
        x: Math.floor(position.u * depth.resultWidth),
        y: Math.floor(position.v * depth.resultHeight),
    };
    const sample = coordinate && depth.depthSamples?.[coordinate.y * depth.resultWidth + coordinate.x];
    const range = depth?.range;
    const meters = sample && range ? range[0] + (sample - 1) / 65534 * (range[1] - range[0]) : null;
    const readout = depth?.depthSamples
        ? `${zh ? '估计深度' : 'estimated depth'} ${meters === null ? '—' : `${meters.toFixed(2)} m`}`
        : zh ? '重新推理后可读深度' : 'run inference again for a depth reading';
    return <div className={`BrowserTaskResultPane${isDepth ? ' depth-result' : ''}`}
        data-frame-index={frameIndex}
        aria-label={language === Language.CHINESE ? '处理结果' : 'Processed result'}>
        <div className='BrowserTaskResultHeader'>
            {browserTaskOutcomes?.length > 1 ? <select
                aria-label={language === Language.CHINESE ? '选择处理结果' : 'Select result'}
                value={selectedBrowserResult} onChange={event => onSelectBrowserResult(Number(event.target.value))}
            >
                {browserTaskOutcomes.map((outcome, index) =>
                    <option key={index} value={index}>{outcome.title}</option>)}
            </select> : <strong>{title}</strong>}
            {coordinate && <span className='BrowserDepthReadout'>
                {`(${zh ? '当前坐标' : 'Pixel'} (${coordinate.x}, ${coordinate.y}), ${readout})`}
            </span>}
            <button type='button' onClick={onCloseBrowserTaskOutcome}
                aria-label={language === Language.CHINESE ? '关闭处理结果' : 'Close result'}>×</button>
        </div>
        <div className='BrowserTaskResultImage' style={!isVideoMode && isDepth
            ? {padding: ViewPointSettings.CANVAS_MIN_MARGIN_PX} : undefined}>
            {browserTaskOutcome?.preview
                ? <img key={frameIndex} src={browserTaskOutcome.preview} alt={title}
                    onPointerMove={depth ? move : undefined} onPointerLeave={depth ? () => setPosition(null) : undefined}/>
                : <span>{zh ? '当前帧暂无深度结果' : 'No depth result for this frame'}</span>}
        </div>
        {!isDepth && <p>{browserTaskOutcome?.detail}</p>}
    </div>;
}

export const EditorViewportContent: React.FC<Props> = (props) => {
    const {language, isVideoMode, imageData, totalImageCount, size,
        videoProcessing, isDragActive, openFileDialog, browserTaskOutcome, activeQueueItem} = props;
    const hasResult = Boolean(browserTaskOutcome?.preview || (isVideoMode && props.videoDepthOpen));
    const hasDepthComparison = hasResult && !isVideoMode && Boolean(browserTaskOutcome?.depth);
    const [activePane, setActivePane] = React.useState<ComparisonPane>('original');
    const selectPane: React.ReactEventHandler<HTMLDivElement> = ({target}) => {
        if (target instanceof Element) {
            setActivePane(target.closest('.BrowserTaskResultPane') ? 'result' : 'original');
        }
    };
    const comparisonInteraction = hasResult ? selectPane : undefined;
    React.useEffect(() => setActivePane('original'), [hasResult, isVideoMode, activeQueueItem?.id]);
    // 视频模式下每帧的 ImageData 都是新对象、id 各不相同；mask 属于任务结果而不是帧。
    // 若依赖 imageData.id，effect 会逐帧重跑（清空 overlay → 异步重载 → 重绘），
    // 带分割结果时主画布就会每帧闪一下。视频模式用稳定 key 只在结果来源变化时重跑。
    const maskOverlaySource = browserTaskOutcome?.maskOverlay;
    const maskOverlayImageId = isVideoMode ? 'video-mode' : imageData?.id;
    React.useLayoutEffect(() => {
        EditorModel.maskOverlay = null;
        if (!maskOverlaySource || !imageData) {
            EditorActions.fullRender();
            return undefined;
        }
        const overlay = new Image();
        overlay.onload = () => {
            EditorModel.maskOverlay = overlay;
            EditorActions.fullRender();
        };
        overlay.src = maskOverlaySource;
        return () => {
            overlay.onload = null;
            if (EditorModel.maskOverlay === overlay) EditorModel.maskOverlay = null;
            EditorActions.fullRender();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [maskOverlaySource, maskOverlayImageId]);
    React.useLayoutEffect(() => {
        if (!EditorModel.editor || !EditorModel.canvas) return;
        ViewPortActions.updateViewPortSize();
        ViewPortActions.updateDefaultViewPortImageRect();
        ViewPortActions.resizeViewPortContent();
        EditorActions.fullRender();
    }, [hasResult, hasDepthComparison]);
    const resultPane = <BrowserTaskResultPane props={props}/>;
    if (isVideoMode) return <VideoEditor editorSize={size} resultPane={browserTaskOutcome?.preview ? resultPane : null} key='video-editor'
        activeComparisonPane={activePane} onComparisonInteraction={selectPane}
        renderDepthFrame={props.videoDepthOpen ? (depth, frameIndex) => <BrowserTaskResultPane frameIndex={frameIndex} props={{
            ...props,
            browserTaskOutcome: depth ? createDepthPreview(depth) : null,
            browserTaskOutcomes: null,
            onCloseBrowserTaskOutcome: props.onCloseVideoDepth,
        }}/> : undefined}/>;
    if (imageData) return <>
        <div className={`EditorCanvasComparison${hasResult ? ' with-result' : ''}${hasDepthComparison ? ' depth-comparison' : ''}`}
            data-active-pane={hasResult ? activePane : undefined}
            onPointerDownCapture={comparisonInteraction}
            onFocusCapture={comparisonInteraction}>
            <div className='EditorCanvasOriginal' tabIndex={hasResult ? 0 : undefined}>
                {hasResult && <span className='BrowserTaskOriginalLabel'>
                    {language === Language.CHINESE ? '原图' : 'Original'}
                </span>}
                <Editor size={size} imageData={imageData} key='editor'/>
            </div>
            {resultPane}
        </div>
        <EditorBottomNavigationBar imageData={imageData} size={size}
            totalImageCount={totalImageCount} key='editor-bottom-navigation-bar'/>
    </>;
    if (videoProcessing) return <div className='EmptyProjectView' style={{cursor: 'default'}}>
        <div className='EmptyProjectContent'>
            <div className='VideoProcessingOverlay'>
                <div className='ProcessingSpinner'></div>
                <h2>{videoProcessing.fileName}</h2>
                <p>{videoProcessing.phase}</p>
            </div>
        </div>
    </div>;
    const texts = LanguageConfig[language];
    return <div className={`EmptyProjectView ${isDragActive ? 'drag-active' : ''}`}
        onClick={openFileDialog} style={{cursor: 'pointer'}}>
        <div className='EmptyProjectContent'>
            <img draggable={false} alt='empty-project' src='ico/box-opened.png'/>
            <h2>{texts.welcomeTitle}</h2>
            <p>{isDragActive ? texts.dragActiveMessage : texts.welcomeDescription}</p>
        </div>
    </div>;
};
