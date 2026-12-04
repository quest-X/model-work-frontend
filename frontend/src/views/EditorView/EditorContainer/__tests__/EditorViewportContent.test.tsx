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
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: '关闭处理结果'}));
    expect(onClose).toHaveBeenCalledTimes(1);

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
