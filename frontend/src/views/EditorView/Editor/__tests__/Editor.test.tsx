import React from 'react';
import {act, fireEvent, render} from '@testing-library/react';
import {AIActions} from '../../../../logic/actions/AIActions';
import {EditorActions} from '../../../../logic/actions/EditorActions';
import {ImageActions} from '../../../../logic/actions/ImageActions';
import {ViewPortActions} from '../../../../logic/actions/ViewPortActions';
import {ImageRepository} from '../../../../logic/imageRepository/ImageRepository';
import {VideoSelector} from '../../../../store/selectors/VideoSelector';
import {ImageData} from '../../../../store/labels/types';
import {FileUtil} from '../../../../utils/FileUtil';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelType} from '../../../../data/enums/LabelType';
import {EditorModel} from '../../../../staticModels/EditorModel';
import {Editor} from '../Editor';

const imageData = (id: string): ImageData => ({
    ...ImageDataUtil.createImageDataFromFileData(new File([id], `${id}.jpg`, {type: 'image/jpeg'})),
    id,
    loadStatus: true,
});

describe('Editor rapid switching', () => {
    beforeEach(() => {
        Object.defineProperty(URL, 'revokeObjectURL', {
            configurable: true,
            value: jest.fn(),
        });
        ImageRepository.clearAllCache();
        jest.spyOn(VideoSelector, 'isVideoMode').mockReturnValue(false);
        jest.spyOn(EditorActions, 'mountRenderEnginesAndHelpers').mockImplementation(() => undefined);
        jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
        jest.spyOn(ViewPortActions, 'updateViewPortSize').mockImplementation(() => undefined);
        jest.spyOn(ViewPortActions, 'updateDefaultViewPortImageRect').mockImplementation(() => undefined);
        jest.spyOn(ViewPortActions, 'resizeViewPortContent').mockImplementation(() => undefined);
        jest.spyOn(EditorActions, 'setLoadingStatus').mockImplementation(() => undefined);
        jest.spyOn(EditorActions, 'setActiveImage').mockImplementation(() => undefined);
        jest.spyOn(AIActions, 'detect').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        ImageRepository.clearAllCache();
    });

    it('reloads a repository miss and ignores the previous image when it resolves late', async () => {
        const resolvers = new Map<string, (image: HTMLImageElement) => void>();
        jest.spyOn(FileUtil, 'loadImage').mockImplementation(file => new Promise(resolve => {
            resolvers.set(file.name, resolve);
        }));
        const oldData = imageData('old-frame');
        const newData = imageData('new-frame');
        const updateImageDataById = jest.fn();
        const props = {
            size: {width: 800, height: 600},
            imageData: oldData,
            activeLabelType: LabelType.RECT,
            updateImageDataById,
            activePopupType: null,
            activeLabelId: null,
            customCursorStyle: null,
            imageDragMode: false,
            zoom: 1,
        };
        const {rerender} = render(<Editor {...props}/>);
        rerender(<Editor {...props} imageData={newData}/>);

        const lateImage = new Image();
        lateImage.src = 'blob:old-frame';
        await act(async () => {
            resolvers.get('old-frame.jpg')(lateImage);
        });

        expect(ImageRepository.getById('old-frame')).toBeUndefined();
        expect(EditorActions.setActiveImage).not.toHaveBeenCalled();

        const currentImage = new Image();
        currentImage.src = 'blob:new-frame';
        await act(async () => {
            resolvers.get('new-frame.jpg')(currentImage);
        });

        expect(ImageRepository.getById('new-frame')).toBe(currentImage);
        expect(EditorActions.setActiveImage).toHaveBeenCalledWith(currentImage);
        expect(updateImageDataById).toHaveBeenCalledWith(
            'new-frame',
            expect.objectContaining({loadStatus: true}),
        );
    });

    it('renders the source image when history restores the same image ID', async () => {
        const currentData = imageData('cat');
        const cachedImage = new Image();
        cachedImage.src = 'blob:cat';
        ImageRepository.storeImage(currentData.id, cachedImage);
        const props = {
            size: {width: 800, height: 600},
            imageData: currentData,
            activeLabelType: LabelType.RECT,
            updateImageDataById: jest.fn(),
            activePopupType: null,
            activeLabelId: null,
            customCursorStyle: null,
            imageDragMode: false,
            zoom: 1,
        };
        const restoredImage = new Image();
        restoredImage.src = 'blob:restored-cat';
        const loadImage = jest.spyOn(FileUtil, 'loadImage').mockResolvedValue(restoredImage);
        const {rerender} = render(<Editor {...props}/>);
        expect(EditorActions.setActiveImage).toHaveBeenLastCalledWith(cachedImage);

        ImageRepository.clearAllCache();
        await act(async () => {
            rerender(<Editor {...props} imageData={{...currentData, loadStatus: false}}/>);
        });

        expect(loadImage).toHaveBeenCalledWith(currentData.fileData);
        expect(EditorActions.setActiveImage).toHaveBeenLastCalledWith(restoredImage);
    });

    it('keeps plain wheel navigation for images without seeking through video frames', () => {
        const currentData = imageData('wheel-frame');
        const cachedImage = new Image();
        cachedImage.src = 'blob:wheel-frame';
        ImageRepository.storeImage(currentData.id, cachedImage);
        const nextImage = jest.spyOn(ImageActions, 'goToNextImage').mockImplementation(() => undefined);
        const previousImage = jest.spyOn(ImageActions, 'goToPreviousImage').mockImplementation(() => undefined);
        const zoom = jest.spyOn(ViewPortActions, 'zoomByDelta').mockImplementation(() => undefined);
        const {container} = render(<Editor
            size={{width: 800, height: 600}}
            imageData={currentData}
            activeLabelType={LabelType.RECT}
            updateImageDataById={jest.fn()}
            activePopupType={null}
            activeLabelId={null}
            customCursorStyle={null}
            imageDragMode={false}
            zoom={1}
        />);
        const canvas = container.querySelector('canvas.ImageCanvas');

        fireEvent.wheel(canvas, {deltaY: 120});
        fireEvent.wheel(canvas, {deltaY: -120});
        expect(nextImage).toHaveBeenCalledTimes(1);
        expect(previousImage).toHaveBeenCalledTimes(1);

        jest.mocked(VideoSelector.isVideoMode).mockReturnValue(true);
        fireEvent.wheel(canvas, {deltaY: 120});
        fireEvent.wheel(canvas, {deltaY: -120});
        expect(nextImage).toHaveBeenCalledTimes(1);
        expect(previousImage).toHaveBeenCalledTimes(1);

        fireEvent.wheel(canvas, {deltaY: 20, ctrlKey: true});
        expect(zoom).toHaveBeenCalledWith(-0.2);
    });

    it('fits the canvas on the second middle click without changing left clicks', () => {
        const fit = jest.spyOn(ViewPortActions, 'setDefaultZoom').mockImplementation(() => undefined);
        EditorModel.primaryRenderingEngine = {update: jest.fn()} as unknown as typeof EditorModel.primaryRenderingEngine;
        EditorModel.supportRenderingEngine = null;
        const {container} = render(<Editor
            size={{width: 800, height: 600}}
            imageData={imageData('middle-click')}
            activeLabelType={LabelType.RECT}
            updateImageDataById={jest.fn()}
            activePopupType={null}
            activeLabelId={null}
            customCursorStyle={null}
            imageDragMode={false}
            zoom={1}
        />);
        const canvas = container.querySelector('canvas.ImageCanvas');

        fireEvent.mouseDown(canvas, {button: 1, detail: 1});
        fireEvent.mouseUp(window, {button: 1});
        expect(fit).not.toHaveBeenCalled();
        fireEvent.mouseDown(canvas, {button: 1, detail: 2});
        expect(fit).toHaveBeenCalledTimes(1);
        fireEvent.mouseDown(canvas, {button: 0, detail: 2});
        expect(fit).toHaveBeenCalledTimes(1);
    });
});
