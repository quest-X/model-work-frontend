import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {EditorViewportContent} from '../EditorViewportContent';
import {Language} from '../../../../data/LanguageConfig';

jest.mock('../../VideoEditor/VideoEditor', () => function MockViewport({resultPane}: {resultPane?: React.ReactNode}) {
    return <div>video viewport{resultPane}</div>;
});
jest.mock('../../Editor/Editor', () => function MockViewport() { return <div>image viewport</div>; });
jest.mock('../../EditorBottomNavigationBar/EditorBottomNavigationBar', () => function MockViewport() { return <div>image navigation</div>; });

it('preserves video fallback, progress and empty-state import', () => {
    const onOpen = jest.fn();
    const props: React.ComponentProps<typeof EditorViewportContent> = {
        activeQueueItem: null,
        language: Language.ENGLISH, isVideoMode: true, imageData: null, totalImageCount: 0,
        size: {width: 640, height: 480}, videoProcessing: null, isDragActive: false, openFileDialog: onOpen,
    };
    const view = render(<EditorViewportContent {...props}/>);
    expect(screen.getByText('video viewport')).toBeInTheDocument();
    view.rerender(<EditorViewportContent {...props} isVideoMode={false}
        videoProcessing={{fileName: 'loading.mp4', phase: 'Uploading', progress: 20}}/>);
    expect(screen.getByText('loading.mp4')).toBeInTheDocument();
    view.rerender(<EditorViewportContent {...props} isVideoMode={false}/>);
    fireEvent.click(screen.getByAltText('empty-project'));
    expect(onOpen).toHaveBeenCalledTimes(1);
});

it('places the original and inference result side by side without a dialog', () => {
    const onClose = jest.fn();
    const props: React.ComponentProps<typeof EditorViewportContent> = {
        activeQueueItem: null, language: Language.CHINESE, isVideoMode: false,
        imageData: {id: 'current'} as never, totalImageCount: 1,
        size: {width: 640, height: 480}, videoProcessing: null, isDragActive: false,
        openFileDialog: jest.fn(), onCloseBrowserTaskOutcome: onClose,
        browserTaskOutcome: {title: 'Pose：1 人', detail: '骨架预览', preview: 'data:image/png;base64,preview'},
    };
    const view = render(<EditorViewportContent {...props}/>);
    expect(screen.getByText('image viewport')).toBeInTheDocument();
    expect(screen.getByText('原图')).toBeInTheDocument();
    expect(screen.getByLabelText('处理结果')).toBeInTheDocument();
    expect(screen.getByAltText('Pose：1 人')).toHaveAttribute('src', props.browserTaskOutcome.preview);
    expect(screen.getByText('骨架预览')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const comparison = view.container.querySelector('.EditorCanvasComparison');
    expect(comparison).toHaveAttribute('data-active-pane', 'original');
    fireEvent.pointerDown(screen.getByAltText('Pose：1 人'));
    expect(comparison).toHaveAttribute('data-active-pane', 'result');
    fireEvent.pointerDown(screen.getByText('image viewport'));
    expect(comparison).toHaveAttribute('data-active-pane', 'original');
    fireEvent.focus(screen.getByRole('button', {name: '关闭处理结果'}));
    expect(comparison).toHaveAttribute('data-active-pane', 'result');
    fireEvent.click(screen.getByRole('button', {name: '关闭处理结果'}));
    expect(onClose).toHaveBeenCalledTimes(1);

    view.rerender(<EditorViewportContent {...props} browserTaskOutcome={null}/>);
    expect(comparison).not.toHaveAttribute('data-active-pane');
    view.rerender(<EditorViewportContent {...props}/>);
    expect(comparison).toHaveAttribute('data-active-pane', 'original');

    view.rerender(<EditorViewportContent {...props} isVideoMode={true}/>);
    expect(screen.getByText('video viewport')).toBeInTheDocument();
    expect(screen.getByLabelText('处理结果')).toBeInTheDocument();
    view.rerender(<EditorViewportContent {...props}
        browserTaskOutcome={{title: 'metadata only', detail: 'no image preview'}}/>);
    expect(screen.queryByLabelText('处理结果')).not.toBeInTheDocument();
    expect(screen.queryByText('原图')).not.toBeInTheDocument();
});

it('keeps instance segmentation on the original canvas without a result column', () => {
    const {container} = render(<EditorViewportContent
        activeQueueItem={null} language={Language.CHINESE} isVideoMode={false}
        imageData={{id: 'current'} as never} totalImageCount={1}
        size={{width: 640, height: 480}} videoProcessing={null} isDragActive={false}
        openFileDialog={jest.fn()}
        browserTaskOutcome={{title: '分割：1 个目标', detail: '彩色掩码叠加显示', maskOverlay: 'data:image/png;base64,preview'}}/>
    );
    expect(screen.getByText('image viewport')).toBeInTheDocument();
    expect(container.querySelector('.EditorCanvasComparison')).not.toHaveClass('with-result');
    expect(screen.queryByLabelText('处理结果')).not.toBeInTheDocument();
    expect(screen.queryByText('原图')).not.toBeInTheDocument();
});

it('reads the depth at the hovered pixel and ignores letterboxing in the preview', () => {
    const properties: React.ComponentProps<typeof EditorViewportContent> = {
        activeQueueItem: null, language: Language.CHINESE, isVideoMode: false,
        imageData: {id: 'depth-image'} as never, totalImageCount: 1,
        size: {width: 640, height: 480}, videoProcessing: null, isDragActive: false,
        openFileDialog: jest.fn(),
        browserTaskOutcome: {title: '深度估计', detail: '估计范围 5.00–10.00 米',
            preview: 'data:image/png;base64,depth', depth: {
                modelName: 'yolo26n-depth.onnx', sourceWidth: 2, sourceHeight: 1,
                resultWidth: 2, resultHeight: 1, range: [5, 10],
                depthSamples: new Uint16Array([1, 65535]),
                visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65},
            }},
    };
    const view = render(<EditorViewportContent {...properties}/>);
    const image = screen.getByAltText('深度估计');
    Object.defineProperties(image, {naturalWidth: {value: 2}, naturalHeight: {value: 1}});
    image.getBoundingClientRect = () => ({left: 0, top: 0, width: 400, height: 400} as DOMRect);
    const pointAt = (x: number, y: number) => fireEvent(image, new MouseEvent('pointermove', {
        bubbles: true, clientX: x, clientY: y,
    }));

    pointAt(100, 200);
    const header = screen.getByText('深度估计').parentElement;
    expect(header).toHaveTextContent('深度估计(当前坐标 (0, 0), 估计深度 5.00 m)');
    expect(screen.queryByText('估计范围 5.00–10.00 米')).not.toBeInTheDocument();
    pointAt(300, 200);
    expect(header).toHaveTextContent('深度估计(当前坐标 (1, 0), 估计深度 10.00 m)');
    pointAt(300, 50);
    expect(screen.queryByText(/当前坐标/)).not.toBeInTheDocument();

    pointAt(300, 200);
    fireEvent.pointerLeave(image);
    expect(screen.queryByText(/当前坐标/)).not.toBeInTheDocument();

    const outcome = properties.browserTaskOutcome;
    view.rerender(<EditorViewportContent {...properties} browserTaskOutcome={{
        ...outcome, depth: {...outcome.depth, depthSamples: undefined},
    }}/>);
    pointAt(100, 200);
    expect(screen.getByText(/重新推理后可读深度/)).toBeInTheDocument();
});
