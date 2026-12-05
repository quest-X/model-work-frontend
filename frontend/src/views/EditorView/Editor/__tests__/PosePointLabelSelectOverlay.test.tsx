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
    const point = {
        id: 'point-1', labelId: null, isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 50, y: 50},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    render(<PosePointLabelSelectOverlay editorData={editorData}
        labelPoints={[point]} labelNames={[{id: 'nose', name: 'nose'}, {id: 'eye', name: 'left_eye'}]}
        visible onChange={onChange} onActivate={onActivate} onInteractionChange={jest.fn()}
        onDragStart={jest.fn()}/>);

    fireEvent.click(screen.getByRole('button', {name: '修改 nose 标签'}));
    expect(onActivate).toHaveBeenCalledWith('point-1');
    fireEvent.click(screen.getByRole('option', {name: 'left_eye'}));
    expect(onChange).toHaveBeenCalledWith('point-1', 'eye');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

it('starts moving a Pose point by dragging its label without opening the selector', () => {
    const onDragStart = jest.fn();
    const point = {
        id: 'point-1', labelId: null, isVisible: true, isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, suggestedLabel: '', point: {x: 50, y: 50},
        poseGroupId: 'person-1', keypointIndex: 0,
    };
    render(<PosePointLabelSelectOverlay editorData={editorData}
        labelPoints={[point]} labelNames={[]} visible onChange={jest.fn()}
        onActivate={jest.fn()} onInteractionChange={jest.fn()} onDragStart={onDragStart}/>);
    const trigger = screen.getByRole('button', {name: '修改 nose 标签'});

    fireEvent.mouseDown(trigger, {button: 0, clientX: 60, clientY: 60});
    fireEvent.mouseMove(document, {clientX: 62, clientY: 61});
    expect(onDragStart).not.toHaveBeenCalled();
    fireEvent.mouseMove(document, {clientX: 67, clientY: 60});
    expect(onDragStart).toHaveBeenCalledWith('point-1', 60, 60);
    fireEvent.mouseUp(window, {clientX: 67, clientY: 60});
    fireEvent.click(trigger);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});
