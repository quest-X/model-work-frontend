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

jest.mock('../../SideNavigationBar/SideNavigationBar', () => ({
    SideNavigationBar: ({direction, renderContent}: {direction: string; renderContent: () => React.ReactNode}) =>
        direction === 'RIGHT' ? <aside>{renderContent()}</aside> : null,
}));
jest.mock('../../SideNavigationBar/LabelsToolkit/LabelsToolkit', () => ({
    __esModule: true, default: () => <div>label sidebar</div>,
}));
jest.mock('../../EditorTopNavigationBar/EditorTopNavigationBar', () => ({
    __esModule: true,
    default: ({onBrowserTaskOutcome}: {onBrowserTaskOutcome: (id: string, outcome: unknown) => void}) =>
        <>
            <button type='button' onClick={() => onBrowserTaskOutcome('first-image',
                {title: 'inline result', detail: 'processed frame', preview: 'data:image/png;base64,preview'})}>
                show result
            </button>
            <button type='button' onClick={() => onBrowserTaskOutcome('first-image',
                {title: 'English_springer', detail: '置信度 72.4%', classification: true})}>
                classify image
            </button>
        </>,
}));
jest.mock('../EditorViewportContent', () => ({EditorViewportContent: ({imageData, browserTaskOutcome}:
    {imageData?: unknown; browserTaskOutcome?: {title: string}}) =>
    <div>{imageData ? 'occupied canvas' : 'empty canvas'}{browserTaskOutcome?.title}</div>}));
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

it('clears the inline result when the active frame changes', async () => {
    const first = {...ImageDataUtil.createImageDataFromFileData(new File(['first'], 'first.jpg')),
        id: 'first-image'};
    const second = {...ImageDataUtil.createImageDataFromFileData(new File(['second'], 'second.jpg')),
        id: 'second-image'};
    store.dispatch(updateImageData([first, second]));
    store.dispatch(updateActiveImageIndex(0));
    render(<Provider store={store}><EditorContainer/></Provider>);
    fireEvent.click(screen.getByRole('button', {name: 'show result'}));
    expect(screen.getByText(/inline result/)).toBeInTheDocument();
    store.dispatch(updateActiveImageIndex(1));
    await waitFor(() => expect(screen.queryByText(/inline result/)).not.toBeInTheDocument());
});

it('opens the inference sidebar for classification and keeps the canvas unsplit', () => {
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'dog.webp')),
        id: 'first-image'};
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    render(<Provider store={store}><EditorContainer/></Provider>);

    expect(screen.getByText('label sidebar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'classify image'}));
    const result = screen.getByRole('region', {name: '图像分类结果'});
    expect(result).toHaveTextContent('English_springer');
    expect(result).toHaveTextContent('置信度 72.4%');
    expect(screen.getByText('occupied canvas')).toBeInTheDocument();
    expect(screen.queryByText('label sidebar')).not.toBeInTheDocument();
});
