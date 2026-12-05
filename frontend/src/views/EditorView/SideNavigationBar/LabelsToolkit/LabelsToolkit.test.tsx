import React from 'react';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {Provider} from 'react-redux';
import LabelsToolkit from './LabelsToolkit';
import {store} from '../../../../index';
import {LabelType} from '../../../../data/enums/LabelType';
import {SmartAnnotationActions} from '../../../../logic/actions/SmartAnnotationActions';
import {updateSmartAnnotationActiveStatus} from '../../../../store/general/actionCreators';
import {updateActiveImageIndex, updateActiveLabelViewType, updateImageData, updateLabelNames} from '../../../../store/labels/actionCreators';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../../utils/LabelUtil';
import AllLabelsList from '../AllLabelsList/AllLabelsList';

it('lists saved points and SAM prompts under point labels and leaves detection labels separate', () => {
    const pointName = {id: 'landmark', name: '关键点', color: '#ffffff'};
    const detectionName = {id: 'cat', name: '猫', color: '#ff8800'};
    const image = ImageDataUtil.createImageDataFromFileData(new File(['image'], 'cat.jpg'));
    image.labelPoints = [LabelUtil.createLabelPoint(pointName.id, {x: 1, y: 2})];
    image.labelRects = [LabelUtil.createLabelRect(detectionName.id, {x: 4, y: 5, width: 6, height: 7})];
    store.dispatch(updateLabelNames([pointName, detectionName]));
    store.dispatch(updateImageData([image]));
    store.dispatch(updateActiveImageIndex(0));
    store.dispatch(updateSmartAnnotationActiveStatus(true));
    SmartAnnotationActions.addPoint({x: 31, y: 42});
    SmartAnnotationActions.addPoint({x: 50, y: 61}, true);

    const {container} = render(<Provider store={store}><LabelsToolkit/></Provider>);
    const allList = container.querySelector<HTMLElement>('.AllLabelsList');
    const pointList = container.querySelector<HTMLElement>('.PointLabelsList');
    const rectList = container.querySelector<HTMLElement>('.RectLabelsList');
    if (!allList || !pointList || !rectList) throw new Error('Expected all, point, and detection lists');
    const headers = container.querySelectorAll('.LabelsToolkit .Header');
    expect(Array.from(headers, header => header.textContent)).toEqual([
        '查看全部', '点标签', '检测标签', '分割标签',
    ]);
    fireEvent.click(screen.getByText('点标签'));
    expect(store.getState().labels.activeLabelViewType).toBe(LabelType.POINT);
    expect(store.getState().general.smartAnnotationActive).toBe(true);
    expect(within(pointList).getByText('关键点')).toBeInTheDocument();
    expect(within(pointList).getByText('SAM 正点')).toBeInTheDocument();
    expect(within(pointList).getByText('SAM 负点')).toBeInTheDocument();
    expect(within(allList).getByText('SAM 正点')).toBeInTheDocument();
    expect(within(rectList).getByText('猫')).toBeInTheDocument();
    expect(within(rectList).getAllByAltText('remove label')).toHaveLength(1);

    const negativeRow = within(pointList).getByText('SAM 负点').closest<HTMLElement>('.LabelInputField');
    if (!negativeRow) throw new Error('Expected a negative prompt row');
    fireEvent.click(within(negativeRow).getByAltText('remove label'));
    expect(within(pointList).queryByText('SAM 负点')).not.toBeInTheDocument();
    expect(within(allList).queryByText('SAM 负点')).not.toBeInTheDocument();
    expect(SmartAnnotationActions.getPromptRects()).toHaveLength(1);
});

it('shows saved AI label eyes as visible when no visibility override exists', () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['image'], 'visibility-default.jpg'));
    image.id = 'visibility-default-image';
    image.labelRects = [{...LabelUtil.createLabelRect('cat', {x: 1, y: 1, width: 4, height: 4}),
        isCreatedByAI: true}];
    image.labelPolygons = [{...LabelUtil.createLabelPolygon('cat', [
        {x: 1, y: 1}, {x: 5, y: 1}, {x: 5, y: 5},
    ]), isCreatedByAI: true}];
    store.dispatch(updateLabelNames([{id: 'cat', name: '猫', color: '#ff8800'}]));
    expect(store.getState().ai.imageAIStates.has(image.id)).toBe(false);

    const {container} = render(<Provider store={store}>
        <AllLabelsList size={{width: 320, height: 300}} imageData={image}/>
    </Provider>);
    const eyes = container.querySelectorAll('.AllLabelsList img[alt="label is hidden"]');
    expect(eyes).toHaveLength(2);
    expect(Array.from(eyes, eye => eye.getAttribute('src'))).toEqual(['ico/eye.png', 'ico/eye.png']);
});

it('folds the open group into its next neighbor, or its previous neighbor at the end', () => {
    store.dispatch(updateSmartAnnotationActiveStatus(false));
    store.dispatch(updateActiveLabelViewType(LabelType.ALL));
    render(<Provider store={store}><LabelsToolkit/></Provider>);
    const all = screen.getByRole('button', {name: '查看全部'});
    const point = screen.getByRole('button', {name: '点标签'});
    const detection = screen.getByRole('button', {name: '检测标签'});
    const segmentation = screen.getByRole('button', {name: '分割标签'});

    fireEvent.click(all);
    expect(all).toHaveAttribute('aria-expanded', 'false');
    expect(point).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(point);
    expect(detection).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(detection);
    expect(segmentation).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(segmentation);
    expect(segmentation).toHaveAttribute('aria-expanded', 'false');
    expect(detection).toHaveAttribute('aria-expanded', 'true');
    expect(store.getState().labels.activeLabelType).toBe(LabelType.RECT);
});
