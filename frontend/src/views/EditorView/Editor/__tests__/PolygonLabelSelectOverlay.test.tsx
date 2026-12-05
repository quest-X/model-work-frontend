import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {EditorData} from '../../../../data/EditorData';
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {PolygonLabelSelectOverlay} from '../PolygonLabelSelectOverlay';

const editorData: EditorData = {
    viewPortContentSize: {width: 400, height: 300}, viewPortSize: {width: 400, height: 300},
    realImageSize: {width: 200, height: 100}, defaultRenderImageRect: {x: 10, y: 20, width: 100, height: 50},
    viewPortContentImageRect: {x: 10, y: 20, width: 100, height: 50},
    absoluteViewPortContentScrollPosition: {x: 0, y: 0}, mousePositionOnViewPortContent: null,
    activeKeyCombo: [], zoom: 1,
};
const labelNames = [{id: 'bird', name: 'bird', color: '#ef2aa7'},
    {id: 'dog', name: 'dog', color: '#ff9911'}];
const polygon = {id: 'polygon-1', labelId: 'bird', isVisible: true, isCreatedByAI: true,
    status: LabelStatus.ACCEPTED, suggestedLabel: '',
    vertices: [{x: 100, y: 50}, {x: 120, y: 50}, {x: 110, y: 70}]};

it('opens a selector on the rendered polygon label and updates its class', () => {
    const onChange = jest.fn();
    const onActivate = jest.fn();
    const onInteractionChange = jest.fn();
    const {container} = render(<PolygonLabelSelectOverlay editorData={editorData}
        labelPolygons={[polygon]} labelNames={labelNames} visible
        onChange={onChange} onActivate={onActivate} onInteractionChange={onInteractionChange}/>);
    const trigger = screen.getByRole('button', {name: '修改 bird 标签'});
    const hitbox = container.querySelector('[data-label-polygon-id="polygon-1"]') as HTMLElement;
    expect(parseFloat(hitbox.style.left)).toBeCloseTo(46.6, 1);
    expect(parseFloat(hitbox.style.top)).toBeCloseTo(40.33, 1);
    fireEvent.click(trigger);
    expect(onActivate).toHaveBeenCalledWith('polygon-1');
    expect(screen.getByRole('listbox', {name: '选择标注标签'})).toBeInTheDocument();
    expect(screen.getByRole('option', {name: 'bird'})).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('option', {name: 'dog'}));
    expect(onChange).toHaveBeenCalledWith('polygon-1', 'dog');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

it('allows clearing a suggested polygon label and excludes hidden shapes', () => {
    const onChange = jest.fn();
    const {container} = render(<PolygonLabelSelectOverlay editorData={editorData}
        labelPolygons={[{...polygon, labelId: null, suggestedLabel: 'bird'},
            {...polygon, id: 'hidden', isVisible: false},
            {...polygon, id: 'undecided', status: LabelStatus.UNDECIDED}]}
        labelNames={labelNames} visible onChange={onChange} onActivate={jest.fn()}
        onInteractionChange={jest.fn()}/>);
    expect(container.querySelectorAll('.PolygonLabelDropdown')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', {name: '修改 bird 标签'}));
    fireEvent.click(screen.getByRole('option', {name: 'none'}));
    expect(onChange).toHaveBeenCalledWith('polygon-1', '');
});

it('keeps clicking a polygon label from placing a point prompt on the canvas', () => {
    const canvasMouseDown = jest.fn();
    render(<div onMouseDown={canvasMouseDown}>
        <PolygonLabelSelectOverlay editorData={editorData} labelPolygons={[polygon]}
            labelNames={labelNames} visible onChange={jest.fn()} onActivate={jest.fn()}
            onInteractionChange={jest.fn()}/>
    </div>);
    const trigger = screen.getByRole('button', {name: '修改 bird 标签'});
    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
    expect(canvasMouseDown).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox', {name: '选择标注标签'})).toBeInTheDocument();
});
