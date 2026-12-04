import React from 'react';
import {ISize} from '../../../interfaces/ISize';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {ImageData} from '../../../store/labels/types';
import {QueueItem} from '../../../store/queue/types';
import VideoEditor from '../VideoEditor/VideoEditor';
import Editor from '../Editor/Editor';
import EditorBottomNavigationBar from '../EditorBottomNavigationBar/EditorBottomNavigationBar';
import {VideoImportProgress} from './EditorFileImport';
import {BrowserTaskOutcome} from '../../../logic/actions/BrowserTaskActions';
import {EditorModel} from '../../../staticModels/EditorModel';
import {ViewPortActions} from '../../../logic/actions/ViewPortActions';
import {EditorActions} from '../../../logic/actions/EditorActions';
import {InferencePreviewSelection, ResultImagePreview} from '../InferenceResultsView/InferenceResultsView';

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
    inferencePreview?: InferencePreviewSelection | null;
    onCloseInferencePreview: () => void;
}

function renderResultPane({language, browserTaskOutcome, onCloseBrowserTaskOutcome,
    browserTaskOutcomes, selectedBrowserResult, onSelectBrowserResult,
    inferencePreview, onCloseInferencePreview}: Props): React.ReactNode {
    if (inferencePreview) return <ResultImagePreview
        result={inferencePreview.result} image={inferencePreview.image}
        language={language} onClose={onCloseInferencePreview}/>;
    if (!browserTaskOutcome?.preview) return null;
    return <div className={`BrowserTaskResultPane${browserTaskOutcome.depth ? ' depth-result' : ''}`}
        aria-label={language === Language.CHINESE ? '处理结果' : 'Processed result'}>
        <div className='BrowserTaskResultHeader'>
            {browserTaskOutcomes?.length > 1 ? <select
                aria-label={language === Language.CHINESE ? '选择处理结果' : 'Select result'}
                value={selectedBrowserResult} onChange={event => onSelectBrowserResult(Number(event.target.value))}
            >
                {browserTaskOutcomes.map((outcome, index) =>
                    <option key={index} value={index}>{outcome.title}</option>)}
            </select> : <strong>{browserTaskOutcome.title}</strong>}
            <button type='button' onClick={onCloseBrowserTaskOutcome}
                aria-label={language === Language.CHINESE ? '关闭处理结果' : 'Close result'}>×</button>
        </div>
        <div className='BrowserTaskResultImage'>
            <img src={browserTaskOutcome.preview} alt={browserTaskOutcome.title}/>
        </div>
        <p>{browserTaskOutcome.detail}</p>
    </div>;
}

export const EditorViewportContent: React.FC<Props> = (props) => {
    const {language, isVideoMode, imageData, totalImageCount, size,
        videoProcessing, isDragActive, openFileDialog, browserTaskOutcome, inferencePreview} = props;
    const hasResult = Boolean(inferencePreview || browserTaskOutcome?.preview);
    React.useLayoutEffect(() => {
        EditorModel.maskOverlay = null;
        const source = browserTaskOutcome?.maskOverlay;
        if (!source || !imageData) {
            EditorActions.fullRender();
            return undefined;
        }
        const overlay = new Image();
        overlay.onload = () => {
            EditorModel.maskOverlay = overlay;
            EditorActions.fullRender();
        };
        overlay.src = source;
        return () => {
            overlay.onload = null;
            if (EditorModel.maskOverlay === overlay) EditorModel.maskOverlay = null;
            EditorActions.fullRender();
        };
    }, [browserTaskOutcome?.maskOverlay, imageData?.id, isVideoMode]);
    React.useLayoutEffect(() => {
        if (!EditorModel.editor || !EditorModel.canvas) return;
        ViewPortActions.updateViewPortSize();
        ViewPortActions.updateDefaultViewPortImageRect();
        ViewPortActions.resizeViewPortContent();
        EditorActions.fullRender();
    }, [hasResult]);
    const resultPane = renderResultPane(props);
    if (isVideoMode) return <VideoEditor editorSize={size} resultPane={resultPane} key='video-editor'/>;
    if (imageData) return <>
        <div className={`EditorCanvasComparison ${hasResult ? 'with-result' : ''}`}>
            <div className='EditorCanvasOriginal'>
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
