import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Language} from '../../../../data/LanguageConfig';
import {openDemoExample} from '../../../../demo/DemoExamples';
import {AutoSaveService} from '../../../../services/AutoSaveService';
import {IndexedDBManager} from '../../../../utils/IndexedDBManager';
import {HistoryTasks} from './HistoryTasks';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../demo/DemoExamples', () => ({
    ...jest.requireActual('../../../../demo/DemoExamples'),
    openDemoExample: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../../services/AutoSaveService', () => ({
    AutoSaveService: {ensureCurrentStateSaved: jest.fn().mockResolvedValue(undefined)},
}));
jest.mock('../../../../utils/IndexedDBManager', () => ({
    IndexedDBManager: {listAnnotatedProjects: jest.fn(), getWorkspaceId: jest.fn(), getWorkspaceSaveTime: jest.fn()},
}));

it('shows saved tasks alongside fixed examples without delete buttons', async () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([{
        workspaceId: 'saved', projectName: 'saved task', imageCount: 2, labelCount: 1,
        lastModified: new Date(2026, 11, 4, 13, 59).getTime(),
    } as never]);
    render(<HistoryTasks language={Language.CHINESE} embedded/>);
    expect(await screen.findByText('saved task')).toBeInTheDocument();
    expect(screen.getByText('图像, 1/2 张已标注')).toBeInTheDocument();
    expect(screen.getByText(/2026.*13:59/)).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 saved task'})).not.toBeInTheDocument();
    expect(screen.getByText('固定示例')).toBeInTheDocument();
    expect(screen.getByText('coco8')).toBeInTheDocument();
    expect(screen.getByText('MIMI_4723_1.MOV')).toBeInTheDocument();
    expect(screen.queryByText('街景 · 语义分割')).not.toBeInTheDocument();
});

it('keeps examples available when no task is saved and loads a copy into the queue', async () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([]);
    jest.mocked(IndexedDBManager.getWorkspaceId).mockReturnValue('current');
    jest.mocked(IndexedDBManager.getWorkspaceSaveTime).mockResolvedValue(1);
    render(<HistoryTasks language={Language.CHINESE} embedded/>);
    const example = await screen.findByText('coco8');
    expect(screen.queryByText('还没有已保存的标注任务')).not.toBeInTheDocument();
    fireEvent.click(example.closest('button'));
    await waitFor(() => expect(openDemoExample).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-ultralytics-coco8'})));
    expect(AutoSaveService.ensureCurrentStateSaved).toHaveBeenCalledTimes(1);
    expect(screen.getByText('coco8')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 coco8'})).not.toBeInTheDocument();
});
