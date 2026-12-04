import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useSelector} from 'react-redux';
import {AppState} from '../../../store';
import {Language} from '../../../data/LanguageConfig';
import {PopupActions} from '../../../logic/actions/PopupActions';
import {getEngineBaseUrl} from '../../../utils/DefaultBackendUrl';
import {SmartAnnotationActions} from '../../../logic/actions/SmartAnnotationActions';
import {LabelsSelector} from '../../../store/selectors/LabelsSelector';
import {isDemoMode} from '../../../demo/DemoMode';
import {BROWSER_OCR_MODEL} from '../../../demo/DemoInferenceCatalog';
import type {OCRRegion} from '../../../demo/BrowserOcr';
import {ExporterUtil} from '../../../utils/ExporterUtil';
import {GenericYesNoPopup} from '../GenericYesNoPopup/GenericYesNoPopup';
import './OCRPopup.scss';

async function currentMediaFile(): Promise<File | null> {
    const image = LabelsSelector.getActiveImageData();
    if (!image) return null;
    const blob = await SmartAnnotationActions.resolveImageBlob(image);
    if (!blob?.size) return null;
    return blob instanceof File ? blob : new File([blob], 'video-frame.jpg', {type: blob.type});
}

async function recognizeOnEngine(file: File, model: string, signal: AbortSignal): Promise<OCRRegion[]> {
    const body = new FormData();
    body.append('file', file);
    body.append('model', model);
    const response = await fetch(`${getEngineBaseUrl()}/ocr`, {method: 'POST', body, signal});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || `HTTP ${response.status}`);
    return data.results;
}

export const OCRPanel: React.FC<{language: Language; browser?: boolean}> = ({language, browser = false}) => {
    const zh = language === Language.CHINESE;
    const [file, setFile] = useState<File | null>(null);
    const [model, setModel] = useState(BROWSER_OCR_MODEL);
    const [preparing, setPreparing] = useState(browser);
    const [preview, setPreview] = useState('');
    const [size, setSize] = useState({width: 0, height: 0});
    const [results, setResults] = useState<OCRRegion[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!file) { setPreview(''); return undefined; }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);
    useEffect(() => () => {
        const active = request.current;
        request.current = null;
        active?.abort();
    }, []);

    const recognize = useCallback(async (source: File, selectedModel: string) => {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true);
        setError('');
        setResults(null);
        const timeout = window.setTimeout(() => controller.abort(), 10 * 60 * 1000);
        const stopWaiting = () => {
            if (request.current !== controller) return;
            request.current = null;
            setBusy(false);
            setError(browser
                ? (zh ? '已停止等待，浏览器中的识别可能仍在运行。' : 'Stopped waiting; browser inference may still be running.')
                : (zh ? '已停止等待；服务端当前推理或下载可能仍在运行。' : 'Stopped waiting; server inference or download may still be running.'));
        };
        controller.signal.addEventListener('abort', stopWaiting, {once: true});
        try {
            const rows = browser
                ? await (await import('../../../demo/BrowserOcr')).recognizeBrowserText(source, controller.signal)
                : await recognizeOnEngine(source, selectedModel, controller.signal);
            if (controller.signal.aborted) return;
            if (!Array.isArray(rows) || rows.some((row: OCRRegion) =>
                typeof row.text !== 'string' || !Array.isArray(row.bbox) || row.bbox.length !== 4
                || row.bbox.some(value => !Number.isFinite(value)) || !Number.isFinite(row.confidence))) {
                throw new Error(zh ? '识别结果格式错误' : 'Invalid OCR response');
            }
            setResults(rows);
            if (!browser) window.dispatchEvent(new Event('opensight:model-loaded'));
        } catch (failure) {
            if (request.current === controller) {
                setError(failure instanceof Error ? failure.message : String(failure));
            }
        } finally {
            window.clearTimeout(timeout);
            controller.signal.removeEventListener('abort', stopWaiting);
            if (request.current === controller) { request.current = null; setBusy(false); }
        }
    }, [browser, zh]);

    useEffect(() => {
        if (!browser) return undefined;
        let active = true;
        setPreparing(true);
        void currentMediaFile().then(source => {
            if (!active) return;
            if (!source) throw new Error('Missing image or frame');
            setFile(source);
            void recognize(source, BROWSER_OCR_MODEL);
        }).catch(() => {
            if (active) setError(zh ? '当前图片或视频帧尚未就绪，请重新打开识别或选择图片。'
                : 'The current image or video frame is not ready. Reopen OCR or choose an image.');
        }).finally(() => {
            if (active) setPreparing(false);
        });
        return () => { active = false; };
    }, [browser, recognize, zh]);

    const exportResults = () => {
        try {
            ExporterUtil.saveAs(JSON.stringify({image: file?.name, model, results}, null, 2), 'ocr-results.json');
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
        }
    };

    const chooseImage = (event: React.ChangeEvent<HTMLInputElement>) => {
        const selected = event.target.files?.[0] || null;
        setResults(null); setSize({width: 0, height: 0});
        if (selected && selected.size > 64 * 1024 * 1024) {
            setFile(null); setError(zh ? '图片不能超过 64 MB' : 'Image must be under 64 MB');
        } else { setFile(selected); setError(''); }
    };
    const renderPreview = () => preview && <div className='OCRPreview'>
        <img src={preview} alt={file?.name || ''} onLoad={event => setSize({
            width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight,
        })}/>
        {size.width > 0 && results && <svg aria-label={zh ? '识别区域' : 'Recognized regions'}
            viewBox={`0 0 ${size.width} ${size.height}`}>
            {results.map((row, index) => <rect key={index} x={row.bbox[0]} y={row.bbox[1]}
                width={row.bbox[2] - row.bbox[0]} height={row.bbox[3] - row.bbox[1]}>
                <title>{row.text}</title>
            </rect>)}
        </svg>}
    </div>;
    const renderResults = () => results !== null && <>
        <p role='status'>{zh ? `识别到 ${results.length} 个文字区域` : `${results.length} text regions found`}</p>
        <table><thead><tr><th>{zh ? '文字' : 'Text'}</th><th>{zh ? '置信度' : 'Confidence'}</th>
            <th>{zh ? '原图坐标 (x1, y1, x2, y2)' : 'Source coordinates (x1, y1, x2, y2)'}</th></tr></thead>
            <tbody>{results.map((row, index) => <tr key={index}><td>{row.text}</td>
                <td>{(row.confidence * 100).toFixed(1)}%</td><td>{row.bbox.map(Math.round).join(', ')}</td></tr>)}</tbody>
        </table>
    </>;

    const renderControls = () => <div className='OCRControls'>
        <label>{zh ? '图片' : 'Image'}<input type='file' disabled={busy || preparing} aria-label={zh ? '图片' : 'Image'}
            accept='image/png,image/jpeg,image/webp,image/bmp,image/tiff'
            onChange={chooseImage}/></label>
        {browser ? <span>PP-OCRv5 Mobile</span> : <label>{zh ? '模型' : 'Model'}<select value={model} disabled={busy} aria-label={zh ? '模型' : 'Model'}
            onChange={event => { setModel(event.target.value); setResults(null); setError(''); }}>
            <option value='ppocrv5_mobile'>PP-OCRv5 Mobile</option>
            <option value='ppocrv5_server'>PP-OCRv5 Server</option>
        </select></label>}
        <button type='button' disabled={!file || busy || preparing}
            onClick={() => { if (file) void recognize(file, model); }}>{zh ? '识别' : 'Recognize'}</button>
        {busy && <button type='button' onClick={() => request.current?.abort()}>{zh ? '停止等待' : 'Stop waiting'}</button>}
        {results !== null && <button type='button' onClick={exportResults}>{zh ? '导出 JSON' : 'Export JSON'}</button>}
    </div>;

    return <GenericYesNoPopup title={zh ? '文字识别 OCR' : 'Text Recognition OCR'}
        skipAcceptButton rejectLabel={zh ? '关闭' : 'Close'} onReject={() => PopupActions.close()}
        renderContent={() => <div className='OCRPanel'>
            <p>{zh ? '识别图片中的中英文，查看文字、置信度和原图坐标。首次使用会下载模型。'
                : 'Recognize Chinese and English text with confidence and source-image coordinates. Models download on first use.'}</p>
            {renderControls()}
            {preparing && <p role='status'>{zh ? '正在读取当前图片或视频帧…' : 'Reading the current image or video frame…'}</p>}
            {busy && <p role='status'>{zh ? '正在加载模型或识别图片…' : 'Loading model or recognizing image…'}</p>}
            {error && <p role='alert' className='OCRError'>{error}</p>}
            {renderPreview()}
            {renderResults()}
        </div>}/>;
};

export default function OCRPopup() {
    const language = useSelector((state: AppState) => state.general.language);
    return <OCRPanel language={language} browser={isDemoMode}/>;
}
