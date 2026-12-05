import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {DepthInferenceResults} from './DepthInferenceResults';

it('shows the depth result without a detailed parameters section', () => {
    const openPreview = jest.fn();
    render(<DepthInferenceResults language={Language.CHINESE} details={{
        modelName: 'yolo26n-depth.onnx', range: [.72, 8.83], sourceWidth: 1280, sourceHeight: 720,
        resultWidth: 1280, resultHeight: 720, speed: {preprocess: 4, inference: 25, postprocess: 3},
        visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65},
    }} preview="data:image/png;base64,preview" onOpenPreview={openPreview}/>);

    expect(screen.getByRole('region', {name: '深度估计结果'})).toBeInTheDocument();
    expect(screen.getByRole('img', {name: '深度估计结果'})).toHaveAttribute('src', 'data:image/png;base64,preview');
    expect(screen.getByText('yolo26n-depth')).toBeInTheDocument();
    expect(screen.getByText('0.72–8.83 m')).toBeVisible();
    expect(screen.queryByText(/详细参数|模型推理|25\.0 ms/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: '打开深度估计分屏'}));
    expect(openPreview).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('yolo26n-depth.onnx')).not.toBeInTheDocument();
    expect(screen.queryByText(/预处理|后处理|合计|逐像素米值/)).not.toBeInTheDocument();
    expect(screen.queryByText('Person')).not.toBeInTheDocument();
});
