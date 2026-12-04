import {createDroppedMediaQueueItems, groupDroppedImages, openNewQueueBatch} from '../EditorFileImport';
import {FrameExtractorService} from '../../../../services/FrameExtractorService';
import {QueueItem, QueueItemStatus, QueueItemType} from '../../../../store/queue/types';
import {Action} from '../../../../store/Actions';
import {EditorModel} from '../../../../staticModels/EditorModel';
import {store} from '../../../../index';
import {VideoThumbnailService} from '../../../../services/VideoThumbnailService';
import {FileUtil} from '../../../../utils/FileUtil';
import {AutoSaveService} from '../../../../services/AutoSaveService';
import {QueueActions} from '../../../../logic/actions/QueueActions';
import {ImageRepository} from '../../../../logic/imageRepository/ImageRepository';

jest.mock('../../../../demo/DemoMode', () => ({
    ...jest.requireActual('../../../../demo/DemoMode'),
    isDemoMode: false,
}));
const mockDemo = jest.requireMock<{isDemoMode: boolean}>('../../../../demo/DemoMode');

jest.mock('../../../../services/FrameExtractorService', () => ({
    FrameExtractorService: {openSession: jest.fn(), fetchFrameRange: jest.fn()},
}));

const metadata = {fps: 25, duration: 4, totalFrames: 100, width: 1920, height: 1080};

it('saves the old batch before adding and switching, then saves the new batch', async () => {
    const item = {id: 'new', name: 'new.jpg', type: QueueItemType.IMAGE,
        file: new File(['new'], 'new.jpg', {type: 'image/jpeg'}),
        status: QueueItemStatus.PENDING, uploadedAt: 1};
    const order: string[] = [];
    let activeId = 'old';
    let queueItems = [{...item, id: 'old'}];
    const state = jest.spyOn(store, 'getState').mockImplementation(() => ({
        video: {isVideoMode: false},
        labels: {imagesData: [{id: 'old-image'}]},
        queue: {activeQueueItemId: activeId, items: queueItems},
    } as never));
    const save = jest.spyOn(AutoSaveService, 'ensureCurrentStateSaved').mockImplementation(async () => {
        order.push(activeId === 'old' ? 'save-old' : 'save-new');
    });
    const switchTo = jest.spyOn(QueueActions, 'switchToQueueItem').mockImplementation(async () => {
        order.push('switch');
        activeId = 'new';
    });
    const add = jest.fn(items => {order.push('add'); queueItems = [...queueItems, ...items];});
    try {
        await openNewQueueBatch([item], add);
        expect(order).toEqual(['save-old', 'add', 'switch', 'save-new']);
        expect(switchTo).toHaveBeenCalledWith(item, [{id: 'old-image'}]);
        expect(save).toHaveBeenCalledTimes(2);
    } finally {
        state.mockRestore(); save.mockRestore(); switchTo.mockRestore();
    }
});

it('does not add or switch a batch when preserving old progress fails', async () => {
    const item = {id: 'new', name: 'new.jpg', type: QueueItemType.IMAGE,
        status: QueueItemStatus.PENDING, uploadedAt: 1};
    const save = jest.spyOn(AutoSaveService, 'ensureCurrentStateSaved')
        .mockRejectedValueOnce(new Error('storage full'));
    const switchTo = jest.spyOn(QueueActions, 'switchToQueueItem').mockResolvedValue(undefined);
    const add = jest.fn();
    try {
        await expect(openNewQueueBatch([item], add)).rejects.toThrow('storage full');
        expect(add).not.toHaveBeenCalled();
        expect(switchTo).not.toHaveBeenCalled();
    } finally {
        save.mockRestore(); switchTo.mockRestore();
    }
});

it('turns an occupied legacy canvas into a recoverable old batch before switching', async () => {
    const oldFile = new File(['old pixels'], 'old.jpg', {type: 'image/jpeg'});
    const next = {id: 'new', name: 'new.jpg', type: QueueItemType.IMAGE,
        status: QueueItemStatus.PENDING, uploadedAt: 2};
    const queueItems: QueueItem[] = [];
    const state = {general: {projectData: {name: 'legacy'}}, video: {isVideoMode: false},
        labels: {imagesData: [{id: 'old-image', fileData: oldFile}]},
        queue: {items: queueItems, activeQueueItemId: null as string | null}};
    const getState = jest.spyOn(store, 'getState').mockImplementation(() => state as never);
    const dispatch = jest.spyOn(store, 'dispatch').mockImplementation(action => {
        if (action.type === Action.SET_ACTIVE_QUEUE_ITEM) state.queue.activeQueueItemId = action.payload.itemId;
        return action;
    });
    const order: string[] = [];
    const add = jest.fn((items: QueueItem[]) => {
        order.push(items[0].id === 'new' ? 'add-new' : 'wrap-old');
        queueItems.push(...items);
    });
    const save = jest.spyOn(AutoSaveService, 'ensureCurrentStateSaved').mockImplementation(async () => {
        order.push(state.queue.activeQueueItemId === 'new' ? 'save-new' : 'save-old');
    });
    const switchTo = jest.spyOn(QueueActions, 'switchToQueueItem').mockImplementation(async () => {
        order.push('switch');
        state.queue.activeQueueItemId = 'new';
    });
    try {
        await openNewQueueBatch([next], add);
        expect(order).toEqual(['wrap-old', 'save-old', 'add-new', 'switch', 'save-new']);
        expect(queueItems[0]).toMatchObject({name: 'legacy', file: oldFile});
        expect(ImageRepository.getActiveFileId()).toBe(queueItems[0].id);
    } finally {
        getState.mockRestore(); dispatch.mockRestore(); save.mockRestore(); switchTo.mockRestore();
        ImageRepository.setActiveFileId(null);
    }
});

it('preserves a legacy video even when its frame list is empty', async () => {
    const oldFile = new File(['old video'], 'old.mp4', {type: 'video/mp4'});
    const next = {id: 'new', name: 'new.jpg', type: QueueItemType.IMAGE,
        status: QueueItemStatus.PENDING, uploadedAt: 2};
    const queueItems: QueueItem[] = [];
    const state = {
        general: {projectData: {name: 'legacy video'}},
        video: {isVideoMode: true, activeVideo: {id: 'old-video', fileData: oldFile,
            fps: 25, duration: 4, totalFrames: 100, videoSize: {width: 1920, height: 1080},
            sessionId: 'old-session', preExtractedFrames: undefined}},
        labels: {imagesData: [] as never[]},
        queue: {items: queueItems, activeQueueItemId: null as string | null},
    };
    const getState = jest.spyOn(store, 'getState').mockImplementation(() => state as never);
    const dispatch = jest.spyOn(store, 'dispatch').mockImplementation(action => {
        if (action.type === Action.SET_ACTIVE_QUEUE_ITEM) state.queue.activeQueueItemId = action.payload.itemId;
        return action;
    });
    const add = jest.fn((items: QueueItem[]) => {queueItems.push(...items);});
    const save = jest.spyOn(AutoSaveService, 'ensureCurrentStateSaved').mockResolvedValue();
    const switchTo = jest.spyOn(QueueActions, 'switchToQueueItem').mockImplementation(async () => {
        state.queue.activeQueueItemId = 'new';
    });
    try {
        await openNewQueueBatch([next], add);
        expect(queueItems[0]).toMatchObject({id: 'old-video', file: oldFile,
            videoSessionId: 'old-session', extractionMetadata: metadata});
        expect(save).toHaveBeenCalledTimes(2);
        expect(switchTo).toHaveBeenCalledWith(next, []);
    } finally {
        getState.mockRestore(); dispatch.mockRestore(); save.mockRestore(); switchTo.mockRestore();
        ImageRepository.setActiveFileId(null);
    }
});

it('imports a local demo MOV without MIME or a server session and reports only the unreadable file', async () => {
    mockDemo.isDemoMode = true;
    jest.useFakeTimers();
    jest.mocked(FrameExtractorService.openSession).mockClear();
    const broken = new File(['invalid'], 'broken.mov', {type: 'video/quicktime'});
    const valid = new File(['video'], 'local.MOV');
    const capture = jest.spyOn(VideoThumbnailService, 'capture')
        .mockRejectedValueOnce(new Error('decode failed'))
        .mockResolvedValueOnce(new Blob(['frame'], {type: 'image/jpeg'}));
    const encode = jest.spyOn(FileUtil, 'loadImageBase64').mockResolvedValue('data:image/jpeg;thumbnail');
    const dispatch = jest.spyOn(store, 'dispatch');
    try {
        const progress = jest.fn();
        const items = await createDroppedMediaQueueItems([broken, valid], progress);
        expect(items).toEqual([expect.objectContaining({
            file: valid, type: QueueItemType.VIDEO, thumbnail: 'data:image/jpeg;thumbnail',
        })]);
        expect(items[0].videoSessionId).toBeUndefined();
        expect(capture).toHaveBeenLastCalledWith(valid, 0, expect.any(AbortSignal));
        expect(FrameExtractorService.openSession).not.toHaveBeenCalled();
        expect(progress).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(dispatch.mock.calls)).toContain('broken.mov');
    } finally {
        mockDemo.isDemoMode = false;
        capture.mockRestore();
        encode.mockRestore();
        dispatch.mockRestore();
        jest.clearAllTimers();
        jest.useRealTimers();
    }
});

it('keeps directory grouping and per-video session ownership during imports', async () => {
    const image = new File(['image'], 'a.jpg', {type: 'image/jpeg'});
    Object.defineProperty(image, 'webkitRelativePath', {value: 'project/line-a/a.jpg'});
    const loose = new File(['image'], 'b.jpg', {type: 'image/jpeg'});
    expect([...groupDroppedImages([image, loose])]).toEqual([['line-a', [image]], ['images', [loose]]]);
    const videos = ['a.mp4', 'b.mp4'].map(name => new File(['video'], name, {type: 'video/mp4'}));
    const progress = jest.fn();
    jest.mocked(FrameExtractorService.openSession)
        .mockResolvedValueOnce({...metadata, sessionId: 'session-a'})
        .mockResolvedValueOnce({...metadata, sessionId: 'session-b'});
    jest.mocked(FrameExtractorService.fetchFrameRange).mockResolvedValue([]);
    const items = await createDroppedMediaQueueItems(videos, progress);
    expect(items.map(item => [item.name, item.type, item.status, item.videoSessionId, item.extractionMetadata]))
        .toEqual(videos.map((file, index) => [file.name, QueueItemType.VIDEO, QueueItemStatus.PENDING,
            index === 0 ? 'session-a' : 'session-b', metadata]));
    expect(EditorModel.videoSessionId).toBe('session-b');
    expect(progress).toHaveBeenLastCalledWith(null);
    expect(FrameExtractorService.fetchFrameRange).toHaveBeenNthCalledWith(1, 'session-a', 0, 1);
    expect(FrameExtractorService.fetchFrameRange).toHaveBeenNthCalledWith(2, 'session-b', 0, 1);
});

it('retains a raw video item and the actionable error when extraction fails', async () => {
    jest.useFakeTimers();
    const createElement = document.createElement.bind(document);
    const create = jest.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const element = createElement(tag);
        if (tag === 'video') Object.defineProperty(element, 'src', {set() {
            element.dispatchEvent(new Event('error'));
        }});
        return element;
    });
    const createUrl = URL.createObjectURL;
    const revokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:raw-video');
    URL.revokeObjectURL = jest.fn();
    const dispatch = jest.spyOn(store, 'dispatch');
    try {
        jest.mocked(FrameExtractorService.openSession).mockRejectedValueOnce({response: {data: {detail: 'Disk full'}}});
        const file = new File(['video'], 'fallback.mp4', {type: 'video/mp4'});
        const items = await createDroppedMediaQueueItems([file], jest.fn());
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({file, type: QueueItemType.VIDEO, status: QueueItemStatus.PENDING});
        expect(items[0].videoSessionId).toBeUndefined();
        expect(JSON.stringify(dispatch.mock.calls)).toContain('Disk full');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:raw-video');
    } finally {
        create.mockRestore();
        dispatch.mockRestore();
        URL.createObjectURL = createUrl;
        URL.revokeObjectURL = revokeUrl;
        jest.clearAllTimers();
        jest.useRealTimers();
    }
});

describe('image thumbnail failures', () => {
    const failureModes = ['read error', 'read abort', 'read throw', 'decode error', 'decode abort',
        'source throw', 'canvas throw', 'encode throw', 'missing canvas context'] as const;

    const cases = failureModes.map(failure => ({failure, grouped: false}));
    cases.push({failure: 'decode error', grouped: true});

    it.each(cases)('keeps files and imports the next directory after $failure (folder: $grouped)', async ({failure, grouped}) => {
        const damaged = new File(['broken image'], 'damaged.png', {type: 'image/png'});
        const valid = new File(['valid image'], 'valid.png', {type: 'image/png'});
        Object.defineProperty(damaged, 'webkitRelativePath', {value: 'bad/damaged.png'});
        Object.defineProperty(valid, 'webkitRelativePath', {value: 'good/valid.png'});
        const sibling = new File(['valid image'], 'sibling.png', {type: 'image/png'});
        Object.defineProperty(sibling, 'webkitRelativePath', {value: 'bad/sibling.png'});
        const readers: FileReader[] = [];
        const images: HTMLImageElement[] = [];
        const readAsDataURL = FileReader.prototype.readAsDataURL;
        const read = jest.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader, file) {
            readers.push(this);
            if (file === damaged) {
                if (failure === 'read throw') throw new Error('Cannot read file');
                if (failure === 'read error') {
                    this.dispatchEvent(new ProgressEvent('error'));
                    return;
                }
            }
            readAsDataURL.call(this, file);
            if (file === damaged && failure === 'read abort') this.abort();
        });
        const imageConstructor = jest.spyOn(window, 'Image').mockImplementation(() => {
            const image = document.createElement('img');
            images.push(image);
            Object.defineProperties(image, {
                width: {value: 200},
                height: {value: 50},
                src: {set(value: string) {
                    image.setAttribute('src', value);
                    const broken = value.includes(btoa('broken image'));
                    if (broken && failure === 'source throw') throw new Error('Cannot set image source');
                    const event = broken && failure === 'decode error' ? 'error'
                        : broken && failure === 'decode abort' ? 'abort' : 'load';
                    image.dispatchEvent(new Event(event));
                }},
            });
            return image;
        });
        const drawImage: CanvasRenderingContext2D['drawImage'] = jest.fn();
        if (failure === 'canvas throw') jest.mocked(drawImage).mockImplementationOnce(() => {throw new Error('Cannot draw');});
        const context = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
            .mockReturnValue({drawImage} as CanvasRenderingContext2D);
        if (failure === 'missing canvas context') context.mockReturnValueOnce(null);
        const encode = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;thumbnail');
        if (failure === 'encode throw') encode.mockImplementationOnce(() => {throw new Error('Cannot encode');});
        try {
            const items = await createDroppedMediaQueueItems(grouped ? [damaged, sibling, valid] : [damaged, valid], jest.fn());
            expect(items).toHaveLength(2);
            expect(items[0]).toMatchObject(grouped
                ? {files: [damaged, sibling], name: 'bad', type: QueueItemType.FOLDER, status: QueueItemStatus.PENDING}
                : {file: damaged, type: QueueItemType.IMAGE, status: QueueItemStatus.PENDING});
            expect(items[0].thumbnail).toBeUndefined();
            expect(items[1]).toMatchObject({file: valid, thumbnail: 'data:image/png;thumbnail'});
            expect(drawImage).toHaveBeenLastCalledWith(expect.any(HTMLImageElement), 0, 0, 100, 25);
            for (const reader of readers) {
                expect([reader.onload, reader.onerror, reader.onabort]).toEqual([null, null, null]);
            }
            for (const image of images) {
                expect([image.onload, image.onerror, image.onabort]).toEqual([null, null, null]);
                expect(image.getAttribute('src')).toBeNull();
            }
        } finally {
            read.mockRestore();
            imageConstructor.mockRestore();
            context.mockRestore();
            encode.mockRestore();
        }
    }, 1000);
});
