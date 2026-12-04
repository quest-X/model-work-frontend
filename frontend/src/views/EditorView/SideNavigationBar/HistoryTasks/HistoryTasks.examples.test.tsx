import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Language} from '../../../../data/LanguageConfig';
import {openDemoExample} from '../../../../demo/DemoExamples';
import {AutoSaveService} from '../../../../services/AutoSaveService';
import {IndexedDBManager} from '../../../../utils/IndexedDBManager';
import {ImageRepository} from '../../../../logic/imageRepository/ImageRepository';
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
jest.mock('../../../../logic/imageRepository/ImageRepository', () => ({
    ImageRepository: {getFileCacheSnapshot: jest.fn()},
}));

it('shows only fixed examples in the community demo even when saved tasks exist', () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([{
        workspaceId: 'saved', projectName: 'saved task', imageCount: 2, labelCount: 1,
        lastModified: new Date(2026, 11, 4, 13, 59).getTime(),
    } as never]);
    render(<HistoryTasks language={Language.CHINESE} embedded/>);
    expect(screen.queryByText('saved task')).not.toBeInTheDocument();
    expect(screen.queryByText('1/2 张, 已标注')).not.toBeInTheDocument();
    expect(screen.queryByText(/2026.*13:59/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 saved task'})).not.toBeInTheDocument();
    expect(screen.queryByText('固定示例')).not.toBeInTheDocument();
    expect(screen.getByText('coco8')).toBeInTheDocument();
    expect(screen.getByText('MIMI_4723_1.MOV')).toBeInTheDocument();
    expect(screen.getAllByText('0/8 张, 已标注').length).toBeGreaterThan(0);
    expect(screen.getByText('0/110 帧, 已标注')).toBeInTheDocument();
    expect(screen.queryByText('街景 · 语义分割')).not.toBeInTheDocument();
    expect(IndexedDBManager.listAnnotatedProjects).not.toHaveBeenCalled();
});

it('shows annotation progress for active and cached fixed examples', () => {
    jest.mocked(ImageRepository.getFileCacheSnapshot).mockImplementation(id => id === 'demo-ultralytics-mimi'
        ? [{labelRects: [{id: 'box'}], labelPolygons: [], labelPoints: [], labelLines: []}] as never
        : null);
    render(<HistoryTasks language={Language.CHINESE} embedded
        activeQueueItemId='demo-ultralytics-coco8'
        imagesData={[{labelRects: [], labelPolygons: [{id: 'polygon'}], labelPoints: [], labelLines: []}] as never}/>);
    expect(screen.getByText('1/8 张, 已标注')).toBeInTheDocument();
    expect(screen.getByText('1/110 帧, 已标注')).toBeInTheDocument();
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
