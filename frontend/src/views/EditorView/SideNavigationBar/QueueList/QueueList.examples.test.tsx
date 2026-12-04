import React from 'react';
import {Provider} from 'react-redux';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../index';
import {seedDemoExamples} from '../../../../demo/DemoExamples';
import {QueueActions} from '../../../../logic/actions/QueueActions';
import {addQueueItems} from '../../../../store/queue/actionCreators';
import {QueueItemStatus, QueueItemType} from '../../../../store/queue/types';
import QueueList from './QueueList';

jest.mock('../../../../demo/DemoMode', () => ({...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true}));
jest.mock('../../../../demo/DemoExamples', () => ({
    ...jest.requireActual('../../../../demo/DemoExamples'),
    seedDemoExamples: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../../logic/actions/QueueActions', () => ({QueueActions: {switchToQueueItem: jest.fn()}}));

it('separates built-in examples and keeps their display names after a project rename', async () => {
    const sample = {
        id: 'demo-video-ducks', name: 'renamed project', type: QueueItemType.VIDEO,
        status: QueueItemStatus.COMPLETED, uploadedAt: 1,
    };
    store.dispatch(addQueueItems([
        {id: 'uploaded', name: '照片.jpg', type: QueueItemType.IMAGE, status: QueueItemStatus.COMPLETED, uploadedAt: 1},
        sample,
        {id: 'demo-image-cat', name: 'renamed cat', type: QueueItemType.IMAGE, status: QueueItemStatus.PENDING, uploadedAt: 1},
    ]));
    const {rerender} = render(<Provider store={store}><QueueList/></Provider>);
    expect(screen.getByText('照片.jpg')).toBeInTheDocument();
    expect(screen.queryByText('renamed project')).not.toBeInTheDocument();
    expect(seedDemoExamples).not.toHaveBeenCalled();

    rerender(<Provider store={store}><QueueList examplesOnly/></Provider>);
    await waitFor(() => expect(seedDemoExamples).toHaveBeenCalledWith({fromExamplesTab: true}));
    expect(screen.queryByText('照片.jpg')).not.toBeInTheDocument();
    expect(screen.getByText('示例 · 猫')).toBeInTheDocument();
    fireEvent.click(screen.getByText('示例 · 鸭子视频'));
    expect(QueueActions.switchToQueueItem).toHaveBeenCalledWith(sample, []);
});
