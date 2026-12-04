import React from 'react';
import {ISize} from '../../../../interfaces/ISize';
import Scrollbars from 'react-custom-scrollbars-2';
import {ImageData, LabelName, LabelPoint} from '../../../../store/labels/types';
import './PointLabelsList.scss';
import {
    updateActiveLabelId,
    updateActiveLabelNameId,
    updateImageDataById
} from '../../../../store/labels/actionCreators';
import {AppState} from '../../../../store';
import {connect} from 'react-redux';
import LabelInputField from '../LabelInputField/LabelInputField';
import EmptyLabelList from '../EmptyLabelList/EmptyLabelList';
import {LabelActions} from '../../../../logic/actions/LabelActions';
import {findLast} from 'lodash';
import {LabelStatus} from '../../../../data/enums/LabelStatus';
import {LabelUtil} from '../../../../utils/LabelUtil';
import {Language, LanguageConfig} from '../../../../data/LanguageConfig';

interface IProps {
    size: ISize;
    imageData: ImageData;
    updateImageDataByIdAction: typeof updateImageDataById;
    activeLabelId: string;
    highlightedLabelId: string;
    updateActiveLabelNameIdAction: typeof updateActiveLabelNameId;
    labelNames: LabelName[];
    updateActiveLabelIdAction: typeof updateActiveLabelId;
    language: Language;
}

const PointLabelsList: React.FC<IProps> = (
    {
        size,
        imageData,
        updateImageDataByIdAction,
        labelNames,
        updateActiveLabelNameIdAction,
        activeLabelId,
        highlightedLabelId,
        updateActiveLabelIdAction,
        language
    }
) => {
    const currentTexts = LanguageConfig[language];
    const labelInputFieldHeight = 40;
    const points = (imageData?.labelPoints || []).filter(point => point.status === LabelStatus.ACCEPTED);
    const prompts = (imageData?.labelRects || [])
        .filter(rect => rect.status === LabelStatus.ACCEPTED && LabelUtil.isPointPrompt(rect));
    const labelCount = points.length + prompts.length;
    const listStyle: React.CSSProperties = {
        width: size?.width || 0,
        height: size?.height || 0
    };
    const listStyleContent: React.CSSProperties = {
        width: size?.width || 0,
        height: labelCount * labelInputFieldHeight
    };

    const deletePointLabelById = (labelPointId: string) => {
        if (imageData?.id) {
            LabelActions.deletePointLabelById(imageData.id, labelPointId);
        }
    };

    const togglePointLabelVisibilityById = (labelPointId: string) => {
        if (imageData?.id) {
            LabelActions.toggleLabelVisibilityById(imageData.id, labelPointId);
        }
    };

    const deletePromptById = (id: string) => {
        if (imageData?.id) LabelActions.deleteRectLabelById(imageData.id, id);
    };

    const updatePointLabel = (labelPointId: string, labelNameId: string) => {
        if (!imageData?.id || !imageData?.labelPoints) return;
        
        const newImageData = {
            ...imageData,
            labelPoints: imageData.labelPoints.map((labelPoint: LabelPoint) => {
                if (labelPoint.id === labelPointId) {
                    return {
                        ...labelPoint,
                        labelId: labelNameId
                    }
                }
                return labelPoint
            })
        };
        updateImageDataByIdAction(imageData.id, newImageData);
        updateActiveLabelNameIdAction(labelNameId);
    };

    const onClickHandler = () => {
        updateActiveLabelIdAction(null);
    };

    const getChildren = () => {
        return points
            .map((labelPoint: LabelPoint) => {
                return <LabelInputField
                    size={{
                        width: size?.width || 0,
                        height: labelInputFieldHeight
                    }}
                    isActive={labelPoint.id === activeLabelId}
                    isHighlighted={labelPoint.id === highlightedLabelId}
                    isVisible={labelPoint.isVisible}
                    id={labelPoint.id}
                    key={labelPoint.id}
                    onDelete={deletePointLabelById}
                    value={labelPoint.labelId !== null ? findLast(labelNames, {id: labelPoint.labelId}) : null}
                    options={labelNames}
                    onSelectLabel={updatePointLabel}
                    toggleLabelVisibility={togglePointLabelVisibilityById}
                />
        });
    };

    return (
        <div
            className='PointLabelsList'
            style={listStyle}
            onClickCapture={onClickHandler}
        >
            {labelCount === 0 ?
                <EmptyLabelList
                    labelBefore={currentTexts.markFirstPoint}
                    labelAfter={currentTexts.noLabelsCreated}
                /> :
                <Scrollbars>
                    <div
                        className='PointLabelsListContent'
                        style={listStyleContent}
                    >
                        {getChildren()}
                        {prompts.map(prompt => <LabelInputField
                            size={{width: size?.width || 0, height: labelInputFieldHeight}}
                            isActive={prompt.id === activeLabelId}
                            isHighlighted={prompt.id === highlightedLabelId}
                            isVisible={prompt.isVisible}
                            id={prompt.id}
                            key={prompt.id}
                            pointPrompt={prompt.promptLabel}
                            options={[]}
                            onDelete={deletePromptById}
                            toggleLabelVisibility={togglePointLabelVisibilityById}
                        />)}
                    </div>
                </Scrollbars>
            }
        </div>
    );
};

const mapDispatchToProps = {
    updateImageDataByIdAction: updateImageDataById,
    updateActiveLabelNameIdAction: updateActiveLabelNameId,
    updateActiveLabelIdAction: updateActiveLabelId
};

const mapStateToProps = (state: AppState) => ({
    activeLabelId: state.labels.activeLabelId,
    highlightedLabelId: state.labels.highlightedLabelId,
    labelNames : state.labels.labels,
    language: state.general.language
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(PointLabelsList);
