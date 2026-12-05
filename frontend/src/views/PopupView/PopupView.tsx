import React from 'react';
import './PopupView.scss';
import {PopupWindowType} from '../../data/enums/PopupWindowType';
import {AppState} from '../../store';
import {connect} from 'react-redux';
import {PopupActions} from '../../logic/actions/PopupActions';
import LoadLabelsPopup from './LoadLabelNamesPopup/LoadLabelNamesPopup';
import InsertLabelNamesPopup from './InsertLabelNamesPopup/InsertLabelNamesPopup';
import ExitProjectPopup from './ExitProjectPopup/ExitProjectPopup';
import LoadMoreMediaPopup from './LoadMoreMediaPopup/LoadMoreMediaPopup';
import SuggestLabelNamesPopup from './SuggestLabelNamesPopup/SuggestLabelNamesPopup';
import {CSSHelper} from '../../logic/helpers/CSSHelper';
import {ClipLoader} from 'react-spinners';
import ImportLabelPopup from './ImportLabelPopup/ImportLabelPopup';
import ExportLabelPopup from './ExportLabelsPopup/ExportLabelPopup';
import CallModelPopup from './CallModelPopup/CallModelPopup';
import OCRPopup from './OCRPopup/OCRPopup';
import LoadDetectionModelPopup from './LoadDetectionModelPopup/LoadDetectionModelPopup';
import KeyboardShortcutsPopup from './KeyboardShortcutsPopup/KeyboardShortcutsPopup';
import ChangelogPopup from './ChangelogPopup/ChangelogPopup';
import ModelInspectorPopup, {MODEL_INSPECTOR_ESCAPE_EVENT} from './ModelInspectorPopup/ModelInspectorPopup';
import {useEscapeToClose} from '../../hooks/useEscapeToClose';

interface IProps {
    activePopupType: PopupWindowType | null;
    activeQueueItemId?: string;
}

export const PopupView: React.FC<IProps> = ({activePopupType, activeQueueItemId}) => {
    useEscapeToClose(() => {
        if (activePopupType === PopupWindowType.MODEL_INSPECTOR) {
            const inspectorEscape = new Event(MODEL_INSPECTOR_ESCAPE_EVENT, {cancelable: true});
            window.dispatchEvent(inspectorEscape);
            if (inspectorEscape.defaultPrevented) return;
        }
        PopupActions.close();
    }, Boolean(activePopupType));

    const popupComponents: Partial<Record<PopupWindowType, () => React.ReactNode>> = {
        [PopupWindowType.LOAD_LABEL_NAMES]: () => <LoadLabelsPopup key={activeQueueItemId}/>,
        [PopupWindowType.EXPORT_ANNOTATIONS]: () => <ExportLabelPopup />,
        [PopupWindowType.IMPORT_ANNOTATIONS]: () => <ImportLabelPopup />,
        [PopupWindowType.INSERT_LABEL_NAMES]: () => <InsertLabelNamesPopup key={activeQueueItemId} isUpdate={false} />,
        [PopupWindowType.UPDATE_LABEL]: () => <InsertLabelNamesPopup key={activeQueueItemId} isUpdate={true} />,
        [PopupWindowType.EXIT_PROJECT]: () => <ExitProjectPopup />,
        [PopupWindowType.IMPORT_IMAGES]: () => <LoadMoreMediaPopup />,
        [PopupWindowType.CALL_MODEL]: () => <CallModelPopup />,
        [PopupWindowType.OCR]: () => <OCRPopup />,
        [PopupWindowType.LOAD_DETECTION_MODEL]: () => <LoadDetectionModelPopup />,
        [PopupWindowType.SUGGEST_LABEL_NAMES]: () => <SuggestLabelNamesPopup key={activeQueueItemId}/>,
        [PopupWindowType.KEYBOARD_SHORTCUTS]: () => <KeyboardShortcutsPopup />,
        [PopupWindowType.CHANGELOG]: () => <ChangelogPopup />,
        [PopupWindowType.MODEL_INSPECTOR]: () => <ModelInspectorPopup />,
        [PopupWindowType.LOADER]: () => <ClipLoader size={50} color={CSSHelper.getLeadingColor()} loading={true} />,
    };

    const selectPopup = () => {
        if (!activePopupType) return null;
        const render = popupComponents[activePopupType];
        return render ? render() : null;
    };

    return (
        activePopupType && <div
            className='PopupView'
            onMouseDown={event => {
                const target = event.target as HTMLElement;
                if (target !== event.currentTarget && !target.hasAttribute('data-popup-backdrop')) return;
                PopupActions.close();
            }}>
            {selectPopup()}
        </div>
    );
};

const mapStateToProps = (state: AppState) => ({
    activePopupType: state.general.activePopupType,
    activeQueueItemId: state.queue.activeQueueItemId,
});

export default connect(
    mapStateToProps
)(PopupView);
