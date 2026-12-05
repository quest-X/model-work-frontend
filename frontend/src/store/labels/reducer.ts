import {LabelsActionTypes, LabelsState, ImageData} from './types';
import {Action} from '../Actions';
import {LabelType} from '../../data/enums/LabelType';

const initialState: LabelsState = {
    activeImageIndex: null,
    activeLabelNameId: null,
    activeLabelType: LabelType.ALL, // 默认使用全部标签工具
    activeLabelViewType: LabelType.ALL, // 默认显示全部标签视图
    activeLabelId: null,
    selectedLabelIds: [],
    highlightedLabelId: null,
    imagesData: [],
    firstLabelCreatedFlag: false,
    labels: []
};

// This legacy reducer owns the complete label action surface.
// eslint-disable-next-line complexity
export function labelsReducer(
    state = initialState,
    action: LabelsActionTypes
): LabelsState {
    switch (action.type) {
        case Action.UPDATE_ACTIVE_IMAGE_INDEX: {
            if (state.activeImageIndex === action.payload.activeImageIndex) return state;
            return {
                ...state,
                activeImageIndex: action.payload.activeImageIndex,
                selectedLabelIds: [],
            }
        }
        case Action.UPDATE_ACTIVE_LABEL_NAME_ID: {
            return {
                ...state,
                activeLabelNameId: action.payload.activeLabelNameId
            }
        }
        case Action.UPDATE_ACTIVE_LABEL_ID: {
            return {
                ...state,
                activeLabelId: action.payload.activeLabelId,
                selectedLabelIds: [],
            }
        }
        case Action.UPDATE_SELECTED_LABEL_IDS: {
            return {...state, selectedLabelIds: action.payload.selectedLabelIds};
        }
        case Action.UPDATE_HIGHLIGHTED_LABEL_ID: {
            return {
                ...state,
                highlightedLabelId: action.payload.highlightedLabelId
            }
        }
        case Action.UPDATE_ACTIVE_LABEL_TYPE: {
            return {
                ...state,
                activeLabelType: action.payload.activeLabelType
            }
        }
        case Action.UPDATE_ACTIVE_LABEL_VIEW_TYPE: {
            return {
                ...state,
                activeLabelViewType: action.payload.activeLabelViewType
            }
        }
        case Action.UPDATE_IMAGE_DATA_BY_ID: {
            const nextImageData = action.payload.newImageData;
            return {
                ...state,
                imagesData: state.imagesData.map((imageData: ImageData) =>
                    imageData.id === action.payload.id && !imageData.isDeletedFrame ? nextImageData : imageData
                )
            }
        }
        case Action.ADD_IMAGES_DATA: {
            return {
                ...state,
                imagesData: state.imagesData.concat(action.payload.imageData)
            }
        }
        case Action.UPDATE_IMAGES_DATA: {
            return {
                ...state,
                imagesData: action.payload.imageData.map(imageData => imageData)
            }
        }
        case Action.UPDATE_LABEL_NAMES: {
            return {
                ...state,
                labels: action.payload.labels,
                legacyLabelNames: action.payload.legacyLabelNames ?? state.legacyLabelNames,
            }
        }
        case Action.UPDATE_FIRST_LABEL_CREATED_FLAG: {
            return {
                ...state,
                firstLabelCreatedFlag: action.payload.firstLabelCreatedFlag
            }
        }
        case Action.SELECT_ALL_IMAGES: {
            const shouldSelect = (image: ImageData) => action.payload.selectAll && !image.isDeletedFrame;
            if (state.imagesData.every(image => Boolean(image.isSelected) === shouldSelect(image))) return state;
            return {
                ...state,
                imagesData: state.imagesData.map((imageData: ImageData) => Boolean(imageData.isSelected) === shouldSelect(imageData) ? imageData : ({
                    ...imageData,
                    isSelected: shouldSelect(imageData)
                }))
            }
        }
        case Action.TOGGLE_IMAGE_SELECTION: {
            return {
                ...state,
                imagesData: state.imagesData.map((imageData: ImageData) =>
                    imageData.id === action.payload.imageId
                        ? { ...imageData, isSelected: !imageData.isSelected }
                        : imageData
                )
            }
        }
        case Action.SELECT_IMAGE_RANGE: {
            const { startIndex, endIndex } = action.payload;
            const minIndex = Math.min(startIndex, endIndex);
            const maxIndex = Math.max(startIndex, endIndex);
            const selected = (index: number) => index >= minIndex && index <= maxIndex && !state.imagesData[index].isDeletedFrame;
            if (state.imagesData.every((image, index) => Boolean(image.isSelected) === selected(index))) return state;
            return {
                ...state,
                imagesData: state.imagesData.map((imageData: ImageData, index: number) => Boolean(imageData.isSelected) === selected(index) ? imageData : ({
                    ...imageData,
                    isSelected: selected(index)
                }))
            }
        }
        case Action.DELETE_IMAGE_BY_ID: {
            const { id } = action.payload;
            const newImagesData = state.imagesData.filter((img: ImageData) => img.id !== id);
            const deletedIndex = state.imagesData.findIndex((img: ImageData) => img.id === id);
            let newActiveIndex = state.activeImageIndex;
            if (newImagesData.length === 0) {
                newActiveIndex = null;
            } else if (deletedIndex <= state.activeImageIndex) {
                newActiveIndex = Math.max(0, state.activeImageIndex - 1);
            }
            return {
                ...state,
                imagesData: newImagesData,
                activeImageIndex: newActiveIndex
            }
        }
        case Action.DELETE_SELECTED_IMAGES: {
            const {videoMode, imageId} = action.payload;
            const remove = (image: ImageData) => !image.isDeletedFrame &&
                (imageId === undefined ? image.isSelected : image.id === imageId);
            if (!state.imagesData.some(remove)) return state;
            const current = state.activeImageIndex ?? 0;
            const newImagesData = videoMode
                ? state.imagesData.map(image => remove(image) ? {...image, isDeletedFrame: true, isSelected: false} : image)
                : state.imagesData.filter(image => !remove(image));
            const next = videoMode
                ? newImagesData.findIndex((image, index) => index >= current && !image.isDeletedFrame)
                : Math.min(newImagesData.length - 1, state.imagesData.slice(0, current).filter(image => !remove(image)).length);
            const fallback = videoMode ? newImagesData.reduce((last, image, index) =>
                image.isDeletedFrame ? last : index, -1) : -1;
            return {
                ...state,
                imagesData: newImagesData,
                activeImageIndex: next >= 0 ? next : fallback >= 0 ? fallback : null,
            }
        }
        default:
            return state;
    }
}
