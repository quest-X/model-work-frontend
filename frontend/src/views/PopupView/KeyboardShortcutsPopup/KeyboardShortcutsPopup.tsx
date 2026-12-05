import React, {useEffect, useState} from 'react';
import './KeyboardShortcutsPopup.scss';
import {GenericYesNoPopup} from '../GenericYesNoPopup/GenericYesNoPopup';
import {PopupActions} from '../../../logic/actions/PopupActions';
import {ContextManager} from '../../../logic/hotkey/ContextManager';
import {ContextType} from '../../../data/enums/ContextType';
import {AppState} from '../../../store';
import {connect} from 'react-redux';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {PlatformUtil} from '../../../utils/PlatformUtil';

interface IProps {
    language: Language;
}

const KeyboardShortcutsPopup: React.FC<IProps> = ({language}) => {
    const texts = LanguageConfig[language].keyboardShortcuts;
    const [status, setMountStatus] = useState(false);

    useEffect(() => {
        if (!status) {
            ContextManager.switchCtx(ContextType.POPUP);
            setMountStatus(true);
        }
    }, [status]);

    const onClose = () => {
        PopupActions.close();
    };


    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    const isMac = PlatformUtil.isMac(window.navigator.userAgent);

    const shortcuts = [
        {
            functionality: texts.exitPopup,
            context: texts.popup,
            mac: 'Escape',
            windows: 'Escape'
        },
        {
            functionality: texts.playPauseVideo,
            context: texts.video,
            mac: 'Space',
            windows: 'Space'
        },
        {
            functionality: texts.stepVideoTenFrames,
            context: texts.video,
            mac: 'A / D',
            windows: 'A / D'
        },
        {
            functionality: texts.selectAll,
            context: texts.editor,
            mac: '⌘ + A',
            windows: 'Ctrl + A'
        },
        {
            functionality: texts.clearSelectedMediaAnnotations,
            context: texts.editor,
            mac: '⌘ + A → ⌫',
            windows: 'Ctrl + A → Backspace'
        },
        {
            functionality: texts.deleteSelectedMedia,
            context: texts.editor,
            mac: '⌘ + ⇧ + ⌫',
            windows: 'Ctrl + Shift + Backspace'
        },
        {
            functionality: texts.undo,
            context: texts.editor,
            mac: '⌘ + Z',
            windows: 'Ctrl + Z'
        },
        {
            functionality: texts.deleteSelectedLabel,
            context: texts.editor,
            mac: '⌫',
            windows: 'Backspace / Delete'
        },
        {
            functionality: texts.polygonAutocomplete,
            context: texts.editor,
            mac: 'Enter',
            windows: 'Enter'
        },
        {
            functionality: texts.cancelPolygonDrawing,
            context: texts.editor,
            mac: 'Escape',
            windows: 'Escape'
        },
        {
            functionality: texts.loadPreviousImage,
            context: texts.editor,
            mac: '⌥ + Left',
            windows: 'Ctrl + Left'
        },
        {
            functionality: texts.loadNextImage,
            context: texts.editor,
            mac: '⌥ + Right',
            windows: 'Ctrl + Right'
        },
        {
            functionality: texts.zoomIn,
            context: texts.editor,
            mac: '⌥ + +',
            windows: 'Ctrl + +'
        },
        {
            functionality: texts.zoomOut,
            context: texts.editor,
            mac: '⌥ + -',
            windows: 'Ctrl + -'
        },
        {
            functionality: texts.switchImage,
            context: texts.editor,
            mac: 'Left / Right',
            windows: 'Left / Right'
        },
        {
            functionality: texts.moveImage,
            context: texts.editor,
            mac: 'Up / Down',
            windows: 'Up / Down'
        },
        {
            functionality: texts.save,
            context: texts.editor,
            mac: '⌘ + S',
            windows: 'Ctrl + S'
        },
        {
            functionality: texts.selectLabel,
            context: texts.editor,
            mac: '⌥ + 0-9',
            windows: 'Ctrl + 0-9'
        }
    ];

    const renderContent = () => {
        return (
            <div className="KeyboardShortcutsContent">
                <div className="ShortcutsTable">
                    <div className="TableHeader">
                        <div className="HeaderCell context">{texts.context}</div>
                        <div className="HeaderCell functionality">{texts.functionality}</div>
                        <div className="HeaderCell shortcut">{isMac ? 'Mac' : 'Windows / Linux'}</div>
                    </div>
                    <div className="TableBody">
                        {shortcuts.map((shortcut, index) => (
                            <div key={shortcut.functionality} className="TableRow">
                                <div className="Cell context">
                                    {shortcut.context !== shortcuts[index - 1]?.context ? shortcut.context : null}
                                </div>
                                <div className="Cell functionality">{shortcut.functionality}</div>
                                <div className="Cell shortcut">
                                    <kbd>{isMac ? shortcut.mac : shortcut.windows}</kbd>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="KeyboardShortcutsPopup">
            <GenericYesNoPopup
                title={texts.title}
                renderContent={renderContent}
                acceptLabel={texts.close}
                onAccept={onClose}
                skipRejectButton={true}
            />
        </div>
    );
};

const mapStateToProps = (state: AppState) => ({
    language: state.general.language
});

export default connect(mapStateToProps)(KeyboardShortcutsPopup);
