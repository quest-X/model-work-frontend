import React from 'react';
import {render, screen} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {DepthInferenceResults} from './DepthInferenceResults';

it('shows the depth map as an inference card with detailed metrics', () => {
    render(<DepthInferenceResults language={Language.CHINESE} details={{
        modelName: 'yolo26n-depth.onnx', range: [.72, 8.83], sourceWidth: 1280, sourceHeight: 720,
        resultWidth: 1280, resultHeight: 720, speed: {preprocess: 4, inference: 25, postprocess: 3},
        visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65},
    }} preview="data:image/png;base64,preview"/>);

    expect(screen.getByRole('region', {name: '深度估计结果'})).toBeInTheDocument();
    expect(screen.getByRole('img', {name: '深度估计结果'})).toHaveAttribute('src', 'data:image/png;base64,preview');
    expect(screen.getAllByText('0.72–8.83 m')).toHaveLength(2);
    expect(screen.getByText('25.0 ms')).toBeInTheDocument();
    expect(screen.getByText('详细参数')).toBeInTheDocument();
    expect(screen.getByText('32.0 ms')).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();
    expect(screen.queryByText('Person')).not.toBeInTheDocument();
});
