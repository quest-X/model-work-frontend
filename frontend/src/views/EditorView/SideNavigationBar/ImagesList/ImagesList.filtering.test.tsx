import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {ImagesList} from './ImagesList';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../../utils/LabelUtil';
import {Language} from '../../../../data/LanguageConfig';
import {LabelType} from '../../../../data/enums/LabelType';
import {ImageActions} from '../../../../logic/actions/ImageActions';

jest.mock('../../../../index', () => ({store: {dispatch: jest.fn()}}));
jest.mock('../../../../logic/actions/ImageActions', () => ({ImageActions: {goToImageByIndex: jest.fn()}}));
jest.mock('../../../../logic/hotkey/ContextManager', () => ({ContextManager: {switchCtx: jest.fn()}}));
jest.mock('../../../Common/VirtualList/VirtualList', () => ({
    VirtualList: ({childCount, childRender}: {childCount: number; childRender: (index: number, scrolling: boolean, visible: boolean, style: React.CSSProperties) => React.ReactNode}) =>
        <div data-testid='virtual-list'>{Array.from({length: childCount}, (_, index) =>
            childRender(index, false, true, {}))}</div>,
}));
jest.mock('../ImagePreview/ImagePreview', () => ({
    __esModule: true,
    default: ({imageData, onClick}: {imageData: {id: string}; onClick: React.MouseEventHandler<HTMLDivElement>}) =>
        <div onClick={onClick}>{imageData.id}</div>,
}));

it('refreshes matching previews when filters and annotations change', () => {
    const base = ImageDataUtil.createImageDataFromFileData(new File(['x'], 'image.png'));
    const rect = LabelUtil.createLabelRect('object', {x: 1, y: 1, width: 2, height: 2});
    const images = [
        {...base, id: 'manual-image', labelRects: [rect]},
        {...base, id: 'model-image', labelRects: [{...rect, isCreatedByAI: true}]},
        {...base, id: 'empty-image', labelRects: []},
    ];
    const props = {imagesData: images, activeImageIndex: 0, activeLabelType: LabelType.ALL,
        imageAIStates: new Map(), language: Language.CHINESE};
    const view = render(<ImagesList {...props}/>);
    expect(screen.getByLabelText('按来源')).toHaveDisplayValue('按来源');
    expect(screen.getByLabelText('按任务')).toHaveDisplayValue('按任务');
    expect(screen.getByLabelText('按状态')).toHaveDisplayValue('按状态');
    fireEvent.keyDown(window, {key: 'Control', ctrlKey: true});
    fireEvent.click(screen.getByText('model-image'));
    expect(ImageActions.goToImageByIndex).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByText('manual-image'), {metaKey: true});
    expect(ImageActions.goToImageByIndex).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('按来源'), {target: {value: 'manual'}});
    expect(screen.getByText('manual-image')).toBeInTheDocument();
    expect(screen.queryByText('model-image')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('按来源'), {target: {value: 'model'}});
    expect(screen.getByText('model-image')).toBeInTheDocument();
    expect(screen.queryByText('manual-image')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('按状态'), {target: {value: 'unannotated'}});
    expect(screen.getByText('没有符合筛选条件的图像')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('按来源'), {target: {value: 'all'}});
    expect(screen.getByText('empty-image')).toBeInTheDocument();
    view.rerender(<ImagesList {...props} imagesData={[images[0], images[1], {...images[2], labelRects: [rect]}]}/>);
    expect(screen.getByText('没有符合筛选条件的图像')).toBeInTheDocument();
});

it('updates task options from labels and restores all matching images when status is reset', () => {
    const base = ImageDataUtil.createImageDataFromFileData(new File(['x'], 'image.png'));
    const rect = LabelUtil.createLabelRect('cat', {x: 1, y: 1, width: 2, height: 2});
    const manual = {...base, id: 'manual', labelRects: [rect]};
    const model = {...base, id: 'model', labelRects: [{...rect, isCreatedByAI: true}]};
    const empty = {...base, id: 'empty', labelRects: []};
    const props = {imagesData: [manual, model, empty], activeImageIndex: 0, activeLabelType: LabelType.ALL,
        imageAIStates: new Map(), language: Language.CHINESE};
    const view = render(<ImagesList {...props}/>);
    const task = screen.getByLabelText('按任务');
    expect(task).toHaveTextContent('目标检测');
    expect(task).not.toHaveTextContent('文字识别');
    fireEvent.change(screen.getByLabelText('按状态'), {target: {value: 'unannotated'}});
    expect(screen.getByText('empty')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('按状态'), {target: {value: 'all'}});
    expect(screen.getByLabelText('按状态')).toHaveValue('all');
    expect(screen.getByText('manual')).toBeInTheDocument();
    expect(screen.getByText('model')).toBeInTheDocument();
    view.rerender(<ImagesList {...props} imagesData={[empty, {...model, labelRects: [{...rect,
        isCreatedByAI: true, annotationSource: 'PaddleOCR'}]}]}/>);
    expect(task).not.toHaveTextContent('目标检测');
    expect(task).toHaveTextContent('文字识别');
    fireEvent.change(task, {target: {value: 'ocr'}});
    view.rerender(<ImagesList {...props} imagesData={[empty]}/>);
    expect(task).toHaveValue('all');
    expect(task).not.toHaveTextContent('文字识别');
    expect(screen.getByText('empty')).toBeInTheDocument();
});
