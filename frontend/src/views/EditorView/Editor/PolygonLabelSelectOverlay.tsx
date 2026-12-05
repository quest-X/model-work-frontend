import React, {useEffect, useRef, useState} from 'react';
import {EditorData} from '../../../data/EditorData';
import {LabelStatus} from '../../../data/enums/LabelStatus';
import {PolygonLabelRenderUtil} from '../../../logic/render/PolygonLabelRenderUtil';
import {LabelName, LabelPolygon} from '../../../store/labels/types';
import {RenderEngineUtil} from '../../../utils/RenderEngineUtil';
import {Language} from '../../../data/LanguageConfig';

interface IProps {
    editorData: EditorData;
    labelPolygons: LabelPolygon[];
    labelNames: LabelName[];
    language?: Language;
    visible: boolean;
    onChange: (polygonId: string, labelId: string) => void;
    onActivate: (polygonId: string) => void;
    onInteractionChange: (active: boolean) => void;
}

const stopPropagation = (event: React.SyntheticEvent) => event.stopPropagation();

export const PolygonLabelSelectOverlay: React.FC<IProps> = ({
    editorData, labelPolygons, labelNames, language, visible, onChange, onActivate, onInteractionChange,
}) => {
    const [openPolygonId, setOpenPolygonId] = useState<string | null>(null);
    const layerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const close = (event: MouseEvent) => {
            if (layerRef.current && !layerRef.current.contains(event.target as Node)) {
                setOpenPolygonId(null);
                onInteractionChange(false);
            }
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpenPolygonId(null);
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

    if (!visible || !editorData?.viewPortContentImageRect || !editorData?.realImageSize) return null;

    return <div className='PolygonLabelDropdownLayer' ref={layerRef}>
        {labelPolygons.filter(polygon => polygon.isVisible && polygon.status === LabelStatus.ACCEPTED)
            .map(polygon => {
                const name = PolygonLabelRenderUtil.getLabelName(polygon, labelNames, language);
                const labelText = PolygonLabelRenderUtil.getLabelText(polygon, labelNames, language);
                const points = RenderEngineUtil.transferPolygonFromImageToViewPortContent(
                    polygon.vertices, editorData);
                const bounds = PolygonLabelRenderUtil.getLabelBounds(points, labelText);
                if (!bounds) return null;
                const suggested = labelNames.find(label =>
                    label.name.toLowerCase() === polygon.suggestedLabel?.toLowerCase());
                const value = polygon.labelId || suggested?.id || '';
                const isOpen = openPolygonId === polygon.id;
                const menuStyle: React.CSSProperties = {
                    ...(bounds.x + 130 > editorData.viewPortContentSize.width
                        ? {right: 0, left: 'auto'} : {}),
                    ...(bounds.y + bounds.height + 210 > editorData.viewPortContentSize.height
                        ? {bottom: '100%', top: 'auto'} : {}),
                };
                return <div className={`PolygonLabelDropdown${isOpen ? ' is-open' : ''}`}
                    data-label-polygon-id={polygon.id} key={polygon.id}
                    style={{left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height}}
                    onMouseEnter={() => onInteractionChange(true)}
                    onMouseLeave={() => onInteractionChange(false)}
                    onMouseDown={stopPropagation} onMouseUp={stopPropagation} onClick={stopPropagation}>
                    <button aria-expanded={isOpen} aria-haspopup='listbox'
                        aria-label={`修改 ${name} 标签`} className='PolygonLabelDropdown__trigger'
                        title='点击切换标注标签' type='button'
                        onClick={() => {
                            onActivate(polygon.id);
                            onInteractionChange(true);
                            setOpenPolygonId(isOpen ? null : polygon.id);
                        }}
                        onFocus={() => onActivate(polygon.id)}>
                        <span className='PolygonLabelDropdown__srOnly'>{labelText}</span>
                    </button>
                    {isOpen && <div aria-label='选择标注标签' className='PolygonLabelDropdown__menu'
                        role='listbox' style={menuStyle}>
                        {!labelNames.length && <div className='PolygonLabelDropdown__empty'>暂无标签</div>}
                        <button aria-label='none' aria-selected={!value} role='option' type='button'
                            className={`PolygonLabelDropdown__option${!value ? ' is-selected' : ''}`}
                            onClick={() => {
                                onChange(polygon.id, '');
                                setOpenPolygonId(null);
                                onInteractionChange(false);
                            }}>
                            <span className='PolygonLabelDropdown__swatch'/>none
                        </button>
                        {labelNames.map(label => <button aria-label={label.name}
                            aria-selected={label.id === value} role='option' type='button'
                            className={`PolygonLabelDropdown__option${label.id === value ? ' is-selected' : ''}`}
                            key={label.id} onClick={() => {
                                onChange(polygon.id, label.id);
                                setOpenPolygonId(null);
                                onInteractionChange(false);
                            }}>
                            <span className='PolygonLabelDropdown__swatch'
                                style={{backgroundColor: label.color || '#888'}}/>{label.name}
                        </button>)}
                    </div>}
                </div>;
            })}
    </div>;
};
