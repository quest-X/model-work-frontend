import React from 'react';
import {Provider} from 'react-redux';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../testUtils/storeStub';
import {addQueueItem, setActiveQueueItem} from '../../../../store/queue/actionCreators';
import {updateActiveImageIndex, updateImageData} from '../../../../store/labels/actionCreators';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {QueueItemStatus, QueueItemType} from '../../../../store/queue/types';
import EditorContainer from '../EditorContainer';
import {createDroppedMediaQueueItems, openNewQueueBatch} from '../EditorFileImport';

jest.mock('../../SideNavigationBar/SideNavigationBar', () => ({SideNavigationBar: () => null}));
jest.mock('../../EditorTopNavigationBar/EditorTopNavigationBar', () => () => null);
jest.mock('../EditorViewportContent', () => ({EditorViewportContent: ({imageData}: {imageData?: unknown}) =>
    <div>{imageData ? 'occupied canvas' : 'empty canvas'}</div>}));
jest.mock('../EditorFileImport', () => ({
    createDroppedMediaQueueItems: jest.fn(), openNewQueueBatch: jest.fn(),
}));

it('accepts a file on an occupied canvas and starts a new batch', async () => {
    const original = new File(['old'], 'old.jpg', {type: 'image/jpeg'});
    store.dispatch(addQueueItem({id: 'old-batch', name: 'old.jpg', type: QueueItemType.IMAGE,
        file: original, status: QueueItemStatus.COMPLETED, uploadedAt: 1}));
    store.dispatch(setActiveQueueItem('old-batch'));
    store.dispatch(updateImageData([ImageDataUtil.createImageDataFromFileData(original)]));
    store.dispatch(updateActiveImageIndex(0));
    const incoming = new File(['new'], 'new.jpg', {type: 'image/jpeg'});
    const next = {id: 'new-batch', name: 'new.jpg', type: QueueItemType.IMAGE,
        file: incoming, status: QueueItemStatus.PENDING, uploadedAt: 2};
    jest.mocked(createDroppedMediaQueueItems).mockResolvedValue([next]);
    jest.mocked(openNewQueueBatch).mockResolvedValue();

    expect(store.getState()).toHaveProperty('general');
    render(<Provider store={store}><EditorContainer/></Provider>);
    const canvas = screen.getByText('occupied canvas');
    fireEvent.dragEnter(canvas, {dataTransfer: {types: ['Files'], files: [incoming]}});
    const dropTarget = await screen.findByText('松开以新建批次，原批次进度会先保存');
    fireEvent.drop(dropTarget, {dataTransfer: {types: ['Files'], files: [incoming]}});
    await waitFor(() => expect(createDroppedMediaQueueItems).toHaveBeenCalledWith([incoming], expect.any(Function)));
    expect(openNewQueueBatch).toHaveBeenCalledWith([next], expect.any(Function));
});
