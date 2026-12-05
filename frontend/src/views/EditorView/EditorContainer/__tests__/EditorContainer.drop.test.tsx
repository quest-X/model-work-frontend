import React from 'react';
import {Provider} from 'react-redux';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {store} from '../../../../testUtils/storeStub';
import {addQueueItem, setActiveQueueItem} from '../../../../store/queue/actionCreators';
import {selectImageRange, updateActiveImageIndex, updateImageData} from '../../../../store/labels/actionCreators';
import {updateVideoMode} from '../../../../store/video/actionCreators';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {QueueItemStatus, QueueItemType} from '../../../../store/queue/types';
import EditorContainer from '../EditorContainer';
import {createDroppedMediaQueueItems, openNewQueueBatch} from '../EditorFileImport';
import {UndoActions} from '../../../../logic/actions/UndoActions';
import {EditorModel} from '../../../../staticModels/EditorModel';

jest.mock('../../SideNavigationBar/SideNavigationBar', () => ({
    SideNavigationBar: ({direction, isOpen, renderContent, renderCompanion}: {
        direction: string; isOpen: boolean; renderContent: () => React.ReactNode; renderCompanion: () => React.ReactNode;
    }) => <aside>{direction === 'LEFT' && renderCompanion()}{isOpen && renderContent()}</aside>,
}));
jest.mock('../../../../demo/DemoMode', () => ({
    ...jest.requireActual('../../../../demo/DemoMode'), isDemoMode: true,
}));
jest.mock('../../SideNavigationBar/ImagesList/ImagesList', () => ({__esModule: true,
    default: () => <div>image list</div>,
}));
jest.mock('../../SideNavigationBar/QueueList/QueueList', () => ({__esModule: true,
    default: () => <div>task queue</div>,
}));
jest.mock('../../SideNavigationBar/HistoryTasks/HistoryTasks', () => ({__esModule: true,
    default: ({onImageExampleOpened}: {onImageExampleOpened: () => void}) =>
        <button type="button" onClick={onImageExampleOpened}>Open example</button>,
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

it('clears a preview-only result with the batch shortcut and restores it on undo', () => {
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['first'], 'first.jpg')),
        id: 'first-image', isSelected: false};
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    UndoActions.clear();
    render(<Provider store={store}><EditorContainer/></Provider>);
    fireEvent.click(screen.getByRole('button', {name: 'show result'}));
    const editor = screen.getByText(/occupied canvas/);
    expect(editor).toHaveTextContent('inline result');

    fireEvent.keyDown(editor, {key: 'a', metaKey: true});
    fireEvent.keyDown(editor, {key: 'Backspace', metaKey: true});
    expect(editor).not.toHaveTextContent('inline result');
    fireEvent.keyDown(editor, {key: 'z', metaKey: true});
    expect(editor).toHaveTextContent('inline result');
    expect(UndoActions.canUndo()).toBe(false);
});

it('reopens the last task view after opening an image example or visiting the image list', () => {
    render(<Provider store={store}><EditorContainer/></Provider>);
    const tasks = () => fireEvent.click(screen.getByAltText('tasks'));
    const queue = () => screen.getByRole('button', {name: '当前队列'});
    const examples = () => screen.getByRole('button', {name: '固定示例'});

    tasks();
    expect(queue()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(examples());
    fireEvent.click(screen.getByRole('button', {name: 'Open example'}));
    expect(screen.getByText('image list')).toBeInTheDocument();
    tasks();
    expect(examples()).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(queue());
    fireEvent.click(screen.getByAltText('images'));
    tasks();
    expect(queue()).toHaveAttribute('aria-pressed', 'true');
    tasks();
    expect(screen.queryByRole('button', {name: '当前队列'})).not.toBeInTheDocument();
    tasks();
    expect(queue()).toHaveAttribute('aria-pressed', 'true');
});

it('toggles all media from the Tasks panel and keeps native text selection in an input', () => {
    const images = ['one.jpg', 'two.jpg', 'three.jpg'].map(name => ({
        ...ImageDataUtil.createImageDataFromFileData(new File([name], name)), isSelected: false,
    }));
    store.dispatch(updateImageData(images));
    const {getByRole} = render(<Provider store={store}><EditorContainer/><input aria-label="Project name"/></Provider>);
    fireEvent.click(screen.getByAltText('tasks'));
    const queue = screen.getByRole('button', {name: '当前队列'});
    const selected = () => store.getState().labels.imagesData.map(image => image.isSelected);

    expect(fireEvent.keyDown(getByRole('textbox', {name: 'Project name'}), {key: 'a', metaKey: true})).toBe(true);
    expect(selected()).toEqual([false, false, false]);
    expect(fireEvent.keyDown(queue, {key: 'a', metaKey: true})).toBe(false);
    expect(selected()).toEqual([true, true, true]);
    fireEvent.keyDown(queue, {key: 'a', metaKey: true, repeat: true});
    expect(selected()).toEqual([true, true, true]);
    expect(fireEvent.keyDown(queue, {key: 'a', metaKey: true})).toBe(false);
    expect(selected()).toEqual([false, false, false]);

    const timelineSelection = jest.fn();
    window.addEventListener('opensight:image-selection-changed', timelineSelection);
    try {
        act(() => {
            store.dispatch(updateVideoMode(true));
            store.dispatch(updateImageData(images.map(image => ({...image, isSelected: true}))));
        });
        expect(fireEvent.keyDown(queue, {key: 'a', ctrlKey: true})).toBe(false);
        expect(selected()).toEqual([true, true, true]);
        expect(timelineSelection).toHaveBeenCalledWith(expect.objectContaining({detail: {startIndex: 0, endIndex: 2}}));
        expect(fireEvent.keyDown(queue, {key: 'a', ctrlKey: true})).toBe(false);
        expect(selected()).toEqual([false, false, false]);
        expect(timelineSelection).toHaveBeenLastCalledWith(expect.objectContaining({detail: null}));
    } finally {
        window.removeEventListener('opensight:image-selection-changed', timelineSelection);
        act(() => {store.dispatch(updateVideoMode(false));});
    }
});

it.each([
    {key: 'Backspace'},
    {key: 'Delete'},
    {key: 'Backspace', metaKey: true},
    {key: 'Delete', metaKey: true},
])('clears labels with $key (Meta: $metaKey) when a single image is already selected', (deleteKey) => {
    const image = {...ImageDataUtil.createImageDataFromFileData(new File(['cat'], 'cat.jpg')),
        isSelected: true, labelNameIds: ['cat']};
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    UndoActions.clear();
    const {getByText, getByRole} = render(<Provider store={store}><EditorContainer/>
        <input aria-label="Project name"/></Provider>);
    const editor = getByText('occupied canvas');
    const activeImage = () => store.getState().labels.imagesData[0];
    const selectAll = () => fireEvent.keyDown(editor, {key: 'a', metaKey: true});

    selectAll();
    expect(activeImage().isSelected).toBe(true);
    selectAll();
    expect(activeImage().isSelected).toBe(false);
    selectAll();
    expect(fireEvent.keyDown(getByRole('textbox'), deleteKey)).toBe(true);
    expect(activeImage().labelNameIds).toEqual(['cat']);
    expect(fireEvent.keyDown(editor, deleteKey)).toBe(false);
    expect(activeImage().labelNameIds).toEqual([]);
    expect(activeImage().fileData).toBe(image.fileData);
    expect(fireEvent.keyDown(editor, {key: 'z', metaKey: true})).toBe(false);
    expect(activeImage().labelNameIds).toEqual(['cat']);
    expect(UndoActions.canUndo()).toBe(false);
});

it.each([false, true])('clears selected media labels as one undoable edit (video: %s)', (videoMode) => {
    const images = ['first', 'second', 'third'].map(id => ({
        ...ImageDataUtil.createImageDataFromFileData(new File([id], id)),
        labelNameIds: ['cat'],
        isSelected: videoMode,
    }));
    store.dispatch(updateVideoMode(videoMode));
    store.dispatch(updateImageData(images));
    UndoActions.clear();
    if (videoMode) EditorModel.playbackImageData = images[0];
    const {getByRole, getByText} = render(<Provider store={store}><EditorContainer/>
        <input aria-label="Project name"/></Provider>);
    const editor = getByText('occupied canvas');
    const press = (key: string, modifiers = {}) => fireEvent.keyDown(editor, {key, ...modifiers});
    const read = () => store.getState().labels.imagesData;
    const count = () => read().map(image => image.labelNameIds.length);
    try {
        press('Backspace');
        expect(count()).toEqual([1, 1, 1]);
        press('a', videoMode ? {ctrlKey: true} : {metaKey: true});
        if (videoMode) act(() => { store.dispatch(selectImageRange(0, 1)); });
        expect(fireEvent.keyDown(getByRole('textbox'), {key: 'Backspace'})).toBe(true);
        expect(count()).toEqual([1, 1, 1]);

        expect(press('Backspace')).toBe(false);
        expect(count()).toEqual(videoMode ? [0, 0, 1] : [0, 0, 0]);
        if (videoMode) expect(EditorModel.playbackImageData?.labelNameIds).toEqual([]);
        read().forEach((image, index) => expect(image.fileData).toBe(images[index].fileData));

        expect(press('z', videoMode ? {ctrlKey: true} : {metaKey: true})).toBe(false);
        expect(count()).toEqual([1, 1, 1]);
        if (videoMode) expect(EditorModel.playbackImageData?.labelNameIds).toEqual(['cat']);
        expect(UndoActions.canUndo()).toBe(false);
        read().forEach((image, index) => expect(image.fileData).toBe(images[index].fileData));
    } finally {
        UndoActions.clear();
        EditorModel.playbackImageData = null;
        EditorModel.latestImagesData = null;
        act(() => { store.dispatch(updateVideoMode(false)); });
    }
});

it.each([false, true])('removes selected media and restores both items in one step (video: %s)', (videoMode) => {
    const images = ['first', 'second', 'third'].map((id, index) => ({
        ...ImageDataUtil.createImageDataFromFileData(new File([id], id)),
        labelNameIds: [id], isSelected: index < 2,
    }));
    store.dispatch(updateVideoMode(videoMode));
    store.dispatch(updateImageData(images));
    store.dispatch(updateActiveImageIndex(0));
    UndoActions.clear();
    const {getByText} = render(<Provider store={store}><EditorContainer/></Provider>);
    const editor = getByText('occupied canvas');
    const modifiers = videoMode ? {metaKey: true} : {ctrlKey: true};
    const getLabels = () => store.getState().labels;
    try {
        expect(fireEvent.keyDown(editor, {key: 'Backspace', shiftKey: true, ...modifiers})).toBe(false);
        const deleted = getLabels();
        expect(deleted.imagesData.filter(image => !image.isDeletedFrame)).toEqual([images[2]]);
        expect(deleted.activeImageIndex).toBe(videoMode ? 2 : 0);
        if (videoMode) expect(deleted.imagesData.map(image => image.id)).toEqual(images.map(image => image.id));
        expect(fireEvent.keyDown(editor, {key: 'z', ...modifiers})).toBe(false);
        expect(getLabels().imagesData).toEqual(images);
        expect(getLabels().activeImageIndex).toBe(0);
        expect(UndoActions.canUndo()).toBe(false);
    } finally {
        UndoActions.clear();
        EditorModel.latestImagesData = null;
        act(() => { store.dispatch(updateVideoMode(false)); });
    }
});
