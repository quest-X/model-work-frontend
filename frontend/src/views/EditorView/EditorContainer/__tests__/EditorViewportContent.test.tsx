import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {EditorViewportContent} from '../EditorViewportContent';
import {Language} from '../../../../data/LanguageConfig';

jest.mock('../../VideoEditor/VideoEditor', () => function MockViewport() { return <div>video viewport</div>; });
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
