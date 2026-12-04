import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Language} from '../../../../data/LanguageConfig';
import {IndexedDBManager} from '../../../../utils/IndexedDBManager';
import {openDemoExample} from '../../../../demo/DemoExamples';
import {HistoryTasks} from './HistoryTasks';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../demo/DemoExamples', () => ({
    demoHistoryExamples: [
        {id: 'coco8', name: 'coco8', kind: 'images', files: ['coco8/first.jpg']},
        {id: 'airplane', name: 'airplane_5237590.mp4', kind: 'video', files: ['airplane.mp4']},
    ],
    getDemoExampleThumbnail: (id: string) => `/demo/ultralytics/${id}.jpg`,
    openDemoExample: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../../utils/IndexedDBManager', () => ({
    IndexedDBManager: {listAnnotatedProjects: jest.fn()},
}));

it('lists and opens examples in the history view', async () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([]);
    render(<HistoryTasks language={Language.CHINESE} embedded/>);
    fireEvent.click(await screen.findByRole('button', {name: /coco8/}));
    await waitFor(() => expect(openDemoExample).toHaveBeenCalledWith(expect.objectContaining({id: 'coco8'})));
    const airplane = screen.getByRole('button', {name: /airplane_5237590.mp4/});
    expect(airplane.querySelector('img')).toHaveAttribute('src', '/demo/ultralytics/airplane.jpg');
    expect(screen.queryByText('还没有已保存的标注任务')).not.toBeInTheDocument();
});
