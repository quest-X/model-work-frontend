import React from 'react';
import {render, screen} from '@testing-library/react';
import {Language} from '../../../../data/LanguageConfig';
import {IndexedDBManager} from '../../../../utils/IndexedDBManager';
import {HistoryTasks} from './HistoryTasks';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../utils/IndexedDBManager', () => ({
    IndexedDBManager: {listAnnotatedProjects: jest.fn()},
}));

it('shows saved tasks rather than sample shortcuts in community history', async () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([{
        workspaceId: 'saved', projectName: 'saved task', imageCount: 2, labelCount: 1,
        lastModified: new Date(2026, 11, 4, 13, 59).getTime(),
    } as never]);
    render(<HistoryTasks language={Language.CHINESE} embedded/>);
    expect(await screen.findByText('saved task')).toBeInTheDocument();
    expect(screen.getByText('图像, 1/2 张已标注')).toBeInTheDocument();
    expect(screen.getByText(/2026.*13:59/)).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 saved task'})).not.toBeInTheDocument();
    expect(screen.queryByText('coco8')).not.toBeInTheDocument();
});
