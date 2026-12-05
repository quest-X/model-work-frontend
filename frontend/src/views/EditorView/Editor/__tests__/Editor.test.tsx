import React from 'react';
import {act, fireEvent, render, screen} from '@testing-library/react';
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
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {EditorModel} from '../../../../staticModels/EditorModel';
import {GeneralSelector} from '../../../../store/selectors/GeneralSelector';
import {LabelsSelector} from '../../../../store/selectors/LabelsSelector';
import {PosePointRenderUtil} from '../../../../logic/render/PosePointRenderUtil';
import {DrawUtil} from '../../../../utils/DrawUtil';
import {RenderEngineUtil} from '../../../../utils/RenderEngineUtil';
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
        EditorModel.playbackImageData = null;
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

    it('routes a polygon label dropdown choice into the image annotation', () => {
        jest.spyOn(EditorActions, 'getEditorData').mockReturnValue({
            viewPortContentSize: {width: 200, height: 200}, viewPortSize: {width: 200, height: 200},
            realImageSize: {width: 200, height: 200},
            defaultRenderImageRect: {x: 0, y: 0, width: 200, height: 200},
            viewPortContentImageRect: {x: 0, y: 0, width: 200, height: 200},
            absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
            activeKeyCombo: [], zoom: 1,
        });
        const current = {...imageData('segmentation'), labelPolygons: [{
            id: 'polygon-1', labelId: null, isVisible: true, isCreatedByAI: true,
            status: LabelStatus.ACCEPTED, suggestedLabel: 'object',
            vertices: [{x: 20, y: 20}, {x: 60, y: 20}, {x: 40, y: 60}],
        }]};
        const updateImageDataById = jest.fn();
        const updateActiveLabelId = jest.fn();
        render(<Editor size={{width: 200, height: 200}} imageData={current}
            activeLabelType={LabelType.ALL} activeLabelViewType={LabelType.ALL}
            labelNames={[{id: 'animal', name: 'animal', color: '#33ccaa'}]}
            updateImageDataById={updateImageDataById} updateActiveLabelId={updateActiveLabelId}
            activePopupType={null} activeLabelId={null} customCursorStyle={null}
            imageDragMode={false} zoom={1}/>);

        fireEvent.click(screen.getByRole('button', {name: '修改 object 标签'}));
        fireEvent.click(screen.getByRole('option', {name: 'animal'}));
        expect(updateImageDataById).toHaveBeenCalledWith('segmentation',
            expect.objectContaining({labelPolygons: [expect.objectContaining({
                id: 'polygon-1', labelId: 'animal', suggestedLabel: null,
            })]}));
        expect(updateActiveLabelId).toHaveBeenCalledWith('polygon-1');
    });

    it.each([['image', false], ['video frame', true]])(
        'recolors a pose label after changing its class on a %s', (_mode, hasPlaybackFrame) => {
            const editorData = {
                viewPortContentSize: {width: 200, height: 200}, viewPortSize: {width: 200, height: 200},
                realImageSize: {width: 200, height: 200},
                defaultRenderImageRect: {x: 0, y: 0, width: 200, height: 200},
                viewPortContentImageRect: {x: 0, y: 0, width: 200, height: 200},
                absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
                activeKeyCombo: [], zoom: 1,
            };
            jest.spyOn(EditorActions, 'getEditorData').mockReturnValue(editorData);
            const current = {...imageData('pose-frame'), labelPoints: [{
                id: 'shoulder', labelId: 'left-shoulder', isVisible: true, isCreatedByAI: true,
                status: LabelStatus.ACCEPTED, suggestedLabel: null,
                point: {x: 70, y: 70}, poseGroupId: 'person-1', keypointIndex: 5,
            }]};
            const updateImageDataById = jest.fn();
            render(<Editor size={{width: 200, height: 200}} imageData={current}
                activeLabelType={LabelType.POINT} activeLabelViewType={LabelType.POINT}
                labelNames={[{id: 'left-shoulder', name: 'left_shoulder', color: '#8633ff'},
                    {id: 'new-class', name: 'new_class', color: '#12ab34'}]}
                updateImageDataById={updateImageDataById} activePopupType={null} activeLabelId={null}
                customCursorStyle={null} imageDragMode={false} zoom={1}/>);
            EditorModel.playbackImageData = hasPlaybackFrame ? current : null;
            jest.spyOn(LabelsSelector, 'getLabelNameById').mockImplementation(id =>
                id === 'new-class' ? {id, name: 'new_class', color: '#12ab34'} :
                    {id, name: 'left_shoulder', color: '#8633ff'});
            jest.spyOn(GeneralSelector, 'getEnablePerClassColorationStatus').mockReturnValue(true);
            jest.spyOn(RenderEngineUtil, 'transferPointFromImageToViewPortContent').mockImplementation(point => point);
            const drawBackground = jest.spyOn(DrawUtil, 'drawRectWithFill').mockImplementation(() => undefined);
            jest.spyOn(DrawUtil, 'drawCircleWithFill').mockImplementation(() => undefined);
            jest.spyOn(DrawUtil, 'drawText').mockImplementation(() => undefined);
            const canvas = document.createElement('canvas');
            jest.mocked(EditorActions.fullRender).mockImplementation(() => {
                const renderedImage: ImageData = EditorModel.playbackImageData ??
                    updateImageDataById.mock.lastCall?.[1];
                PosePointRenderUtil.draw(canvas, renderedImage.labelPoints[0], editorData);
            });

            fireEvent.click(screen.getByRole('button', {name: '修改 left_shoulder 标签'}));
            fireEvent.click(screen.getByRole('option', {name: 'new_class'}));

            expect(updateImageDataById).toHaveBeenCalledWith('pose-frame',
                expect.objectContaining({labelPoints: [expect.objectContaining({
                    id: 'shoulder', labelId: 'new-class', suggestedLabel: null,
                })]}));
            if (hasPlaybackFrame) expect(EditorModel.playbackImageData?.labelPoints[0].labelId).toBe('new-class');
            expect(drawBackground).toHaveBeenCalledWith(canvas, expect.any(Object), '#12ab34');
    });

    it('keeps visible class labels clickable while the point prompt tool is active', () => {
        jest.spyOn(GeneralSelector, 'getSmartAnnotationActiveStatus').mockReturnValue(true);
        jest.spyOn(EditorActions, 'getEditorData').mockReturnValue({
            viewPortContentSize: {width: 200, height: 200}, viewPortSize: {width: 200, height: 200},
            realImageSize: {width: 200, height: 200},
            defaultRenderImageRect: {x: 0, y: 0, width: 200, height: 200},
            viewPortContentImageRect: {x: 0, y: 0, width: 200, height: 200},
            absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
            activeKeyCombo: [], zoom: 1,
        });
        const current = {...imageData('mixed'),
            labelRects: [{id: 'rect-1', labelId: 'person', isVisible: true,
                isCreatedByAI: true, status: LabelStatus.ACCEPTED, suggestedLabel: null,
                rect: {x: 5, y: 5, width: 50, height: 50}}],
            labelPolygons: [{id: 'polygon-1', labelId: 'animal', isVisible: true,
                isCreatedByAI: true, status: LabelStatus.ACCEPTED, suggestedLabel: null,
                vertices: [{x: 20, y: 20}, {x: 60, y: 20}, {x: 40, y: 60}]}],
            labelPoints: [{id: 'point-1', labelId: null, isVisible: true,
                isCreatedByAI: true, status: LabelStatus.ACCEPTED, suggestedLabel: null,
                point: {x: 30, y: 30}, poseGroupId: 'pose-1', keypointIndex: 0}]};
        render(<Editor size={{width: 200, height: 200}} imageData={current}
            activeLabelType={LabelType.POINT} activeLabelViewType={LabelType.POINT}
            labelNames={[{id: 'person', name: 'person', color: '#0077aa'},
                {id: 'animal', name: 'animal', color: '#33ccaa'}]}
            updateImageDataById={jest.fn()} activePopupType={null} activeLabelId={null}
            customCursorStyle={null} imageDragMode={false} zoom={1}/>);

        expect(screen.getByRole('button', {name: '修改 person 标签'})).toBeInTheDocument();
        expect(screen.getByRole('button', {name: '修改 animal 标签'})).toBeInTheDocument();
        expect(screen.getByRole('button', {name: '修改 nose 标签'})).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', {name: '修改 animal 标签'}));
        expect(screen.getByRole('listbox', {name: '选择标注标签'})).toBeInTheDocument();
    });
});
