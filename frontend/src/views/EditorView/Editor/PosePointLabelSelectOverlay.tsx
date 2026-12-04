import React, {useEffect, useRef, useState} from 'react';
import {EditorData} from '../../../data/EditorData';
import {LabelStatus} from '../../../data/enums/LabelStatus';
import {PosePointRenderUtil} from '../../../logic/render/PosePointRenderUtil';
import {LabelName, LabelPoint} from '../../../store/labels/types';

interface IProps {
    canvas: HTMLCanvasElement;
    editorData: EditorData;
    labelPoints: LabelPoint[];
    labelNames: LabelName[];
    visible: boolean;
    onChange: (pointId: string, labelId: string) => void;
    onActivate: (pointId: string) => void;
    onInteractionChange: (active: boolean) => void;
}

export const PosePointLabelSelectOverlay: React.FC<IProps> = ({
    canvas, editorData, labelPoints, labelNames, visible, onChange, onActivate, onInteractionChange,
}) => {
    const [openPointId, setOpenPointId] = useState<string | null>(null);
    const layerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const close = (event: MouseEvent) => {
            if (!layerRef.current?.contains(event.target as Node)) {
                setOpenPointId(null);
                onInteractionChange(false);
            }
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpenPointId(null);
                onInteractionChange(false);
            }
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', escape);
        };
    }, [onInteractionChange]);

    if (!visible || !canvas || !editorData?.viewPortContentImageRect || !editorData?.realImageSize) return null;

    return <div className='PosePointLabelLayer' ref={layerRef}>
        {labelPoints.filter(point => point.poseGroupId && point.keypointIndex !== undefined &&
            point.isVisible && point.status === LabelStatus.ACCEPTED).map(point => {
            const bounds = PosePointRenderUtil.getLabelBounds(canvas, point, editorData);
            if (!bounds) return null;
            const name = PosePointRenderUtil.getLabelText(point);
            const isOpen = openPointId === point.id;
            const menuStyle: React.CSSProperties = {
                ...(bounds.y + bounds.height + 210 > canvas.height ? {bottom: '100%', top: 'auto'} : {}),
                ...(bounds.x + 130 > canvas.width ? {right: 0, left: 'auto'} : {}),
            };
            return <div className={`PosePointLabel${isOpen ? ' is-open' : ''}`} key={point.id}
                style={{left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height}}
                onMouseEnter={() => onInteractionChange(true)}
                onMouseLeave={() => onInteractionChange(false)}
                onMouseDown={event => event.stopPropagation()}
                onMouseUp={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}>
                <button className='PosePointLabel__trigger' type='button'
                    aria-label={`修改 ${name} 标签`} aria-haspopup='listbox' aria-expanded={isOpen}
                    title='点击切换关键点标签'
                    onClick={() => {
                        onActivate(point.id);
                        onInteractionChange(true);
                        setOpenPointId(isOpen ? null : point.id);
                    }}>
                    <span className='PosePointLabel__srOnly'>{name}</span>
                </button>
                {isOpen && <div className='PosePointLabel__menu' role='listbox' aria-label='选择关键点标签'
                    style={menuStyle}>
                    {labelNames.map(label => <button key={label.id} type='button' role='option'
                        aria-selected={label.id === point.labelId}
                        className={`PosePointLabel__option${label.id === point.labelId ? ' is-selected' : ''}`}
                        onClick={() => {
                            onChange(point.id, label.id);
                            setOpenPointId(null);
                            onInteractionChange(false);
                        }}>
                        <span className='PosePointLabel__swatch' style={{backgroundColor: label.color || '#888'}}/>
                        {label.name}
                    </button>)}
                </div>}
            </div>;
        })}
    </div>;
};
