import React from 'react';
import {render, screen} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {DepthInferenceResults} from './DepthInferenceResults';

it('shows depth-specific metrics without presenting prior detection cards as depth output', () => {
    render(<DepthInferenceResults language={Language.CHINESE} details={{
        modelName: 'yolo26n-depth.onnx', range: [.72, 8.83], sourceWidth: 1280, sourceHeight: 720,
        resultWidth: 1280, resultHeight: 720, speed: {preprocess: 4, inference: 25, postprocess: 3},
        visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65},
    }}/>);

    expect(screen.getByRole('region', {name: '深度估计结果'})).toBeInTheDocument();
    expect(screen.getByText('0.72–8.83 m')).toBeInTheDocument();
    expect(screen.getByText('25.0 ms')).toBeInTheDocument();
    expect(screen.getByText('32.0 ms')).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();
    expect(screen.queryByText('Person')).not.toBeInTheDocument();
});
