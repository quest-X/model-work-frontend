import React from 'react';
import {Language} from '../../../data/LanguageConfig';
import type {BrowserDepthDetails} from '../../../logic/actions/BrowserTaskActions';
import './DepthInferenceResults.scss';

const milliseconds = (value: number | undefined): string =>
    typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)} ms` : '—';

const labels = {
    zh: {title: '深度估计', result: '深度估计结果', range: '估计距离范围', source: '原图尺寸',
        size: '结果尺寸', colormap: '配色', normalization: '颜色归一化', disparity: '视差',
        opacity: '深度图叠加不透明度', preprocess: '预处理', inference: '模型推理', more: '详细参数',
        postprocess: '后处理', total: '合计',
        note: '颜色用于观察远近，不能按颜色直接换算米数；当前浏览器接口只返回彩色深度图和范围，不提供逐像素米值。'},
    en: {title: 'Depth estimation', result: 'Depth estimation result', range: 'Estimated range',
        source: 'Source size', size: 'Result size', colormap: 'Colormap',
        normalization: 'Color normalization', disparity: 'Disparity', opacity: 'Overlay opacity', more: 'Details',
        preprocess: 'Preprocess', inference: 'Inference', postprocess: 'Postprocess', total: 'Total',
        note: 'Colors show relative depth and cannot be converted directly to meters. The browser API exposes a colorized map and range, not per-pixel metric values.'},
};

export const DepthInferenceResults: React.FC<{details: BrowserDepthDetails; language: Language; preview?: string}> =
    ({details, language, preview}) => {
        const t = language === Language.CHINESE ? labels.zh : labels.en;
        const {range, speed, visualization} = details;
        const total = speed && [speed.preprocess, speed.inference, speed.postprocess].every(Number.isFinite)
            ? speed.preprocess + speed.inference + speed.postprocess : undefined;
        const rangeText = range ? `${range[0].toFixed(2)}–${range[1].toFixed(2)} m` : '—';
        return <section className="DepthInferenceResults" aria-label={t.result}>
            <article className="DepthInferenceResults__card">
                <div className="DepthInferenceResults__header">
                    <h3>{t.title}</h3>
                    <span className="DepthInferenceResults__range">{rangeText}</span>
                </div>
                <div className="DepthInferenceResults__content">
                    {preview && <img className="DepthInferenceResults__thumbnail" src={preview} alt={t.result}/>}
                    <dl>
                        <dt>{t.source}</dt><dd>{details.sourceWidth} × {details.sourceHeight} px</dd>
                        <dt>{t.size}</dt><dd>{details.resultWidth} × {details.resultHeight} px</dd>
                        <dt>{t.inference}</dt><dd>{milliseconds(speed?.inference)}</dd>
                    </dl>
                </div>
                <details className="DepthInferenceResults__details">
                    <summary>{t.more}</summary>
                    <p className="DepthInferenceResults__model">{details.modelName}</p>
                    <dl>
                        <dt>{t.range}</dt><dd>{rangeText}</dd>
                        <dt>{t.colormap}</dt><dd>Jet</dd>
                        <dt>{t.normalization}</dt><dd>{t.disparity}</dd>
                        <dt>{t.opacity}</dt><dd>{Math.round(visualization.depthAlpha * 100)}%</dd>
                        <dt>{t.preprocess}</dt><dd>{milliseconds(speed?.preprocess)}</dd>
                        <dt>{t.postprocess}</dt><dd>{milliseconds(speed?.postprocess)}</dd>
                        <dt>{t.total}</dt><dd>{milliseconds(total)}</dd>
                    </dl>
                    <p className="DepthInferenceResults__note">{t.note}</p>
                </details>
            </article>
        </section>;
    };
