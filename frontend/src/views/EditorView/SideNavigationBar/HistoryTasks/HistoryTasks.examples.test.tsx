import React from 'react';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {Language} from '../../../../data/LanguageConfig';
import {openDemoExample} from '../../../../demo/DemoExamples';
import {AutoSaveService} from '../../../../services/AutoSaveService';
import {IndexedDBManager} from '../../../../utils/IndexedDBManager';
import {ImageRepository} from '../../../../logic/imageRepository/ImageRepository';
import {HistoryTasks} from './HistoryTasks';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../demo/DemoExamples', () => ({
    ...jest.requireActual('../../../../demo/DemoExamples'),
    openDemoExample: jest.fn().mockResolvedValue(true),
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
    expect(screen.queryByText('图像 · 1/2 张, 已标注')).not.toBeInTheDocument();
    expect(screen.queryByText(/2026.*13:59/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 saved task'})).not.toBeInTheDocument();
    expect(screen.queryByText('固定示例')).not.toBeInTheDocument();
    expect(screen.getByText('2. coco128 (128张图像)')).toBeInTheDocument();
    const video = screen.getByRole('button', {name: /MIMI_4723_1\.MOV \(110 帧 @ 30fps\)/});
    expect(video).toHaveClass('queue-item-card');
    expect(video.querySelector('.type-badge')).toHaveAttribute('src', '/ico/pictures.png');
    expect(screen.getAllByTitle('图像 · 0/8 张, 已标注').length).toBeGreaterThan(0);
    expect(screen.getByText('1. coco8-pose (8张图像)')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+\. coco8(?: |-seg)/)).not.toBeInTheDocument();
    expect(screen.getByText('4. mnist160 (160张图像)')).toBeInTheDocument();
    expect(screen.getByTitle('视频 · 0/110 帧, 已标注')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+\. 街景 · 语义分割/)).not.toBeInTheDocument();
    const examples = screen.getAllByTitle('载入当前队列');
    expect(examples).toHaveLength(12);
    examples.forEach((example, index) => {
        expect(example.querySelector('.card-name')?.textContent).toMatch(new RegExp(`^${index + 1}\\. `));
    });
    expect(IndexedDBManager.listAnnotatedProjects).not.toHaveBeenCalled();
});

it('shows annotation progress for active and cached fixed examples', () => {
    jest.mocked(ImageRepository.getFileCacheSnapshot).mockImplementation(id => id === 'demo-ultralytics-mimi'
        ? [{labelRects: [{id: 'box'}], labelPolygons: [], labelPoints: [], labelLines: []}] as never
        : null);
    render(<HistoryTasks language={Language.CHINESE} embedded
        activeQueueItemId='demo-ultralytics-coco128'
        imagesData={[{labelRects: [], labelPolygons: [{id: 'polygon'}], labelPoints: [], labelLines: []}] as never}/>);
    expect(screen.getByTitle('图像 · 1/128 张, 已标注')).toBeInTheDocument();
    expect(screen.getByTitle('视频 · 1/110 帧, 已标注')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /coco128/, pressed: true})).toHaveClass('active');
});

it('updates the fixed example edit time from the matching queue item', () => {
    const {rerender} = render(<HistoryTasks language={Language.CHINESE} embedded/>);
    const video = screen.getByRole('button', {name: /MIMI_4723_1\.MOV/});
    expect(within(video).getByText('暂无编辑时间')).toBeInTheDocument();

    const editedAt = '2026-12-05T04:39:45.000Z';
    rerender(<HistoryTasks language={Language.CHINESE} embedded queueItems={[
        {id: 'demo-ultralytics-mimi', lastEditedAt: Date.parse(editedAt)},
    ]}/>);
    expect(within(video).getByText('最近编辑')).toBeInTheDocument();
    expect(video.querySelector('time')).toHaveAttribute('datetime', editedAt);
    expect(within(screen.getByRole('button', {name: /coco128/})).getByText('暂无编辑时间')).toBeInTheDocument();
});

it('keeps examples available when no task is saved and loads a copy into the queue', async () => {
    jest.mocked(IndexedDBManager.listAnnotatedProjects).mockResolvedValue([]);
    jest.mocked(IndexedDBManager.getWorkspaceId).mockReturnValue('current');
    jest.mocked(IndexedDBManager.getWorkspaceSaveTime).mockResolvedValue(1);
    const onImageExampleOpened = jest.fn();
    render(<HistoryTasks language={Language.CHINESE} embedded onImageExampleOpened={onImageExampleOpened}/>);
    const example = await screen.findByText('2. coco128 (128张图像)');
    expect(screen.queryByText('还没有已保存的标注任务')).not.toBeInTheDocument();
    fireEvent.click(example.closest('button'));
    await waitFor(() => expect(openDemoExample).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-ultralytics-coco128'})));
    await waitFor(() => expect(onImageExampleOpened).toHaveBeenCalledTimes(1));
    expect(AutoSaveService.ensureCurrentStateSaved).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2. coco128 (128张图像)')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: '删除历史任务 coco128'})).not.toBeInTheDocument();
});

it.each([
    ['MIMI_4723_1.MOV', true],
    ['dota8', false],
])('keeps the examples visible after opening %s with result %s', async (name, opened) => {
    jest.mocked(IndexedDBManager.getWorkspaceSaveTime).mockResolvedValue(1);
    jest.mocked(openDemoExample).mockResolvedValueOnce(opened);
    const onImageExampleOpened = jest.fn();
    render(<HistoryTasks language={Language.CHINESE} embedded onImageExampleOpened={onImageExampleOpened}/>);
    const button = screen.getByRole('button', {name: text => text.replace(/^\d+\. /, '').startsWith(name)});
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(onImageExampleOpened).not.toHaveBeenCalled();
});
