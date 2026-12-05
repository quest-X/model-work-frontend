import React from 'react';
import {Language} from '../../../data/LanguageConfig';
import type {BrowserDepthDetails} from '../../../logic/actions/BrowserTaskActions';
import './DepthInferenceResults.scss';

const labels = {
    zh: {title: '深度估计', result: '深度估计结果', range: '估计距离范围', source: '原图尺寸',
        size: '结果尺寸', open: '打开深度估计分屏'},
    en: {title: 'Depth estimation', result: 'Depth estimation result', range: 'Estimated range',
        source: 'Source size', size: 'Result size', open: 'Open depth comparison'},
};

export const DepthInferenceResults: React.FC<{details: BrowserDepthDetails; language: Language; preview?: string;
    onOpenPreview?: () => void}> = ({details, language, preview, onOpenPreview}) => {
        const t = language === Language.CHINESE ? labels.zh : labels.en;
        const {range} = details;
        const rangeText = range ? `${range[0].toFixed(2)}–${range[1].toFixed(2)} m` : '—';
        const modelText = details.modelName ? details.modelName.replace(/\.onnx$/i, '') : '—';
        return <section className="DepthInferenceResults" aria-label={t.result}>
            <article className="DepthInferenceResults__card">
                <div className="DepthInferenceResults__overview">
                    {onOpenPreview && <button className="DepthInferenceResults__open" type="button"
                        aria-label={t.open} title={t.open} onClick={onOpenPreview}/>}
                    <div className="DepthInferenceResults__header">
                        <h3>{t.title}</h3>
                        <span className="DepthInferenceResults__range">{modelText}</span>
                    </div>
                    <div className="DepthInferenceResults__content">
                        {preview && <img className="DepthInferenceResults__thumbnail" src={preview} alt={t.result}/>}
                        <dl>
                            <dt>{t.source}</dt><dd>{details.sourceWidth} × {details.sourceHeight} px</dd>
                            <dt>{t.size}</dt><dd>{details.resultWidth} × {details.resultHeight} px</dd>
                            <dt>{t.range}</dt><dd>{rangeText}</dd>
                        </dl>
                    </div>
                </div>
            </article>
        </section>;
    };
