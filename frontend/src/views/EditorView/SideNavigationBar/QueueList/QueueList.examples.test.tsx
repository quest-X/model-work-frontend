import React from 'react';
import {Provider} from 'react-redux';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../index';
import {openDemoExample, seedDemoExamples} from '../../../../demo/DemoExamples';
import {QueueActions} from '../../../../logic/actions/QueueActions';
import {addQueueItems} from '../../../../store/queue/actionCreators';
import {QueueItemStatus, QueueItemType} from '../../../../store/queue/types';
import QueueList from './QueueList';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../demo/DemoExamples', () => ({
    ...jest.requireActual('../../../../demo/DemoExamples'),
    seedDemoExamples: jest.fn().mockResolvedValue(undefined),
    openDemoExample: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));

it('shows uploads and built-in examples together and keeps their display names after a project rename', async () => {
    const sample = {
        id: 'demo-video-ducks', name: 'renamed project', type: QueueItemType.VIDEO,
        status: QueueItemStatus.COMPLETED, uploadedAt: 1,
    };
    store.dispatch(addQueueItems([
        {id: 'uploaded', name: '照片.jpg', type: QueueItemType.IMAGE, status: QueueItemStatus.COMPLETED, uploadedAt: 1},
        sample,
        {id: 'demo-image-cat', name: 'renamed cat', type: QueueItemType.IMAGE, status: QueueItemStatus.PENDING, uploadedAt: 1},
        {id: 'demo-semantics', name: '旧语义分割示例', type: QueueItemType.FOLDER, status: QueueItemStatus.COMPLETED, uploadedAt: 1},
        {id: 'demo-classify', name: '旧图像分类示例', type: QueueItemType.FOLDER, status: QueueItemStatus.COMPLETED, uploadedAt: 1},
    ]));
    render(<Provider store={store}><QueueList/></Provider>);
    await waitFor(() => expect(seedDemoExamples).toHaveBeenCalledWith());
    expect(screen.getByText('照片.jpg')).toBeInTheDocument();
    expect(screen.queryByText('renamed project')).not.toBeInTheDocument();
    expect(screen.getByText('示例 · 猫')).toBeInTheDocument();
    const cat = screen.getByText('示例 · 猫').closest('[data-queue-item-id="demo-image-cat"]');
    const deleteButton = cat?.querySelector('.card-delete-btn');
    expect(deleteButton).toBeInTheDocument();
    if (!deleteButton) throw new Error('Built-in queue item delete button is missing');
    fireEvent.click(deleteButton);
    expect(store.getState().queue.items.some(item => item.id === 'demo-image-cat')).toBe(false);
    expect(screen.queryByText('街景 · 语义分割')).not.toBeInTheDocument();
    expect(screen.queryByText('旧图像分类示例')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('示例 · 鸭子视频'));
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(sample, []);
    await act(async () => { fireEvent.click(screen.getByText('coco8')); });
    await waitFor(() => expect(openDemoExample).toHaveBeenCalledWith(
        expect.objectContaining({id: 'demo-ultralytics-coco8'})));
});
