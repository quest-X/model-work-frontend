import React from 'react';
import {Provider} from 'react-redux';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../testUtils/storeStub';
import EditorTopNavigationBar from '../EditorTopNavigationBar';
import {getBrowserDetector} from '../../../../demo/BrowserObjectDetector';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));

it('offers selected and built-in model groups and switches YOLO and SAM', async () => {
    global.fetch = jest.fn().mockImplementation(async (input: string) => ({
        json: async () => input.endsWith('/health')
            ? {model: 'yolo26n.onnx', loaded_models: ['yolo26n.onnx'], model_tasks: {'yolo26n.onnx': 'detect'}}
            : {models: []},
    }));
    const {container} = render(<Provider store={store}><EditorTopNavigationBar /></Provider>);
    await waitFor(() => expect(container.querySelector('[data-action="select-inference-model"]')).toHaveAttribute('title', 'ultralytics/yolo26n'));
    fireEvent.click(container.querySelector('[data-action="select-inference-model"]')!);
    expect(screen.getByText(/已选模型/)).toBeInTheDocument();
    expect(screen.getByText(/内置模型/)).toBeInTheDocument();
    expect(screen.queryByText(/外部模型/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('ultralytics/yolo11n'));
    expect(getBrowserDetector()).toBe('yolo11n.onnx');
    expect(screen.getByText(/已选模型 \(2\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Meta/SAM ViT-B'));
    expect(store.getState().general.smartAnnotationActive).toBe(true);
    expect(store.getState().general.eraserMode).toBe(false);
    expect(screen.getByText(/已选模型 \(1\)/)).toBeInTheDocument();
});
