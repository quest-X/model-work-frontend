import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {ImagesList} from './ImagesList';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../../utils/LabelUtil';
import {Language} from '../../../../data/LanguageConfig';
import {LabelType} from '../../../../data/enums/LabelType';

jest.mock('../../../../index', () => ({store: {dispatch: jest.fn()}}));
jest.mock('../../../Common/VirtualList/VirtualList', () => ({
    VirtualList: ({childCount, childRender}: {childCount: number; childRender: (index: number, scrolling: boolean, visible: boolean, style: React.CSSProperties) => React.ReactNode}) =>
        <div data-testid='virtual-list'>{Array.from({length: childCount}, (_, index) =>
            childRender(index, false, true, {}))}</div>,
}));
jest.mock('../ImagePreview/ImagePreview', () => ({
    __esModule: true,
    default: ({imageData}: {imageData: {id: string}}) => <div>{imageData.id}</div>,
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
