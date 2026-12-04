import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {EditorData} from '../../../../data/EditorData';
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {PosePointLabelSelectOverlay} from '../PosePointLabelSelectOverlay';

const editorData: EditorData = {
    viewPortContentSize: {width: 200, height: 200}, viewPortSize: {width: 200, height: 200},
    realImageSize: {width: 200, height: 200}, defaultRenderImageRect: {x: 0, y: 0, width: 200, height: 200},
    viewPortContentImageRect: {x: 0, y: 0, width: 200, height: 200},
    absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
    activeKeyCombo: [], zoom: 1,
};

it('opens a label selector directly on a rendered Pose point name', () => {
    const onChange = jest.fn();
    const onActivate = jest.fn();
    const canvas = document.createElement('canvas');
    const point = {
        id: 'point-1', labelId: null, isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 50, y: 50},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    render(<PosePointLabelSelectOverlay canvas={canvas} editorData={editorData}
        labelPoints={[point]} labelNames={[{id: 'nose', name: 'nose'}, {id: 'eye', name: 'left_eye'}]}
        visible onChange={onChange} onActivate={onActivate} onInteractionChange={jest.fn()}/>);

    fireEvent.click(screen.getByRole('button', {name: '修改 nose 标签'}));
    expect(onActivate).toHaveBeenCalledWith('point-1');
    fireEvent.click(screen.getByRole('option', {name: 'left_eye'}));
    expect(onChange).toHaveBeenCalledWith('point-1', 'eye');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});
