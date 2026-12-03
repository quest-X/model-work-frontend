import React, {useEffect, useState} from 'react';
import './TopNavigationBar.scss';
import StateBar from '../StateBar/StateBar';
import {PopupWindowType} from '../../../data/enums/PopupWindowType';
import {AppState} from '../../../store';
import {connect} from 'react-redux';
import {updateActivePopupType, updateProjectData, updateLanguage} from '../../../store/general/actionCreators';
import {ProjectData} from '../../../store/general/types';
import DropDownMenu from './DropDownMenu/DropDownMenu';
import {TextButton} from '../../Common/TextButton/TextButton';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';
import {QueueItem} from '../../../store/queue/types';
import {updateQueueItem} from '../../../store/queue/actionCreators';

interface IProps {
    updateActivePopupTypeAction: typeof updateActivePopupType;
    updateProjectDataAction: typeof updateProjectData;
    updateLanguageAction: typeof updateLanguage;
    updateQueueItemAction: typeof updateQueueItem;
    projectData: ProjectData;
    queueItems: QueueItem[];
    activeQueueItemId: string | null;
    language: Language;
    hasCoreEngine: boolean;
    hasExtensionEngine: boolean;
}

type ServicesDropdown = 'core' | 'extension' | null;

export const TopNavigationBar: React.FC<IProps> = (props) => {
    const currentTexts = LanguageConfig[props.language];
    const projectName = props.projectData.name;
    const [showActionsDropdown, setShowActionsDropdown] = useState(false);
    const [activeServicesDropdown, setActiveServicesDropdown] = useState<ServicesDropdown>(null);
    const activeQueueItem = props.queueItems.find(item => item.id === props.activeQueueItemId);

    const onFocus = (event: React.FocusEvent<HTMLInputElement>) => {
        event.target.setSelectionRange(0, event.target.value.length);
    };

    const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value
            .toLowerCase()
            .replace(' ', '-');
        props.updateProjectDataAction({
            ...props.projectData,
            name: value
        });
    };

    useEffect(() => {
        const cleanName = props.projectData.name.trim();
        if (!activeQueueItem || !cleanName) return;
        if (activeQueueItem.name !== cleanName) {
            props.updateQueueItemAction(activeQueueItem.id, {name: cleanName});
        }
    }, [
        props.projectData.name,
        activeQueueItem?.id,
        activeQueueItem?.name,
        props.updateQueueItemAction,
    ]);

    const showKeyboardShortcuts = () => props.updateActivePopupTypeAction(PopupWindowType.KEYBOARD_SHORTCUTS);

    const toggleServicesDropdown = (dropdown: Exclude<ServicesDropdown, null>) => {
        setShowActionsDropdown(false);
        setActiveServicesDropdown(activeDropdown => activeDropdown === dropdown ? null : dropdown);
    };

    const openLocalModelManager = () => {
        setActiveServicesDropdown(null);
        props.updateActivePopupTypeAction(PopupWindowType.CALL_MODEL);
    };

    const openModelInspector = () => {
        setActiveServicesDropdown(null);
        props.updateActivePopupTypeAction(PopupWindowType.MODEL_INSPECTOR);
    };

    const toggleLanguage = () => {
        const newLanguage = props.language === Language.CHINESE ? Language.ENGLISH : Language.CHINESE;
        props.updateLanguageAction(newLanguage);
    };

    const toggleActionsDropdown = () => {
        setActiveServicesDropdown(null);
        setShowActionsDropdown(!showActionsDropdown);
    };

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Element;
            if (!target.closest('.ActionsDropdownContainer')) {
                setShowActionsDropdown(false);
            }
        };
        if (showActionsDropdown) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showActionsDropdown]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Element;
            if (!target.closest('.ServicesDropdownContainer')) {
                setActiveServicesDropdown(null);
            }
        };
        if (activeServicesDropdown) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [activeServicesDropdown]);

    const renderCoreServiceOptions = () => (
        <button type='button'
            className='DropDownMenuContentOption active'
            onClick={openLocalModelManager}>
            <div className='Marker'/>
            <img src='ico/ai.png' alt='local-models'/>
            {currentTexts.modelManagement.callModels}
        </button>
    );

    const renderExtensionServiceOptions = () => (
        <button type='button'
            className='DropDownMenuContentOption active'
            onClick={openModelInspector}>
            <div className='Marker'/>
            <img src='ico/eye.png' alt='model-inspector'/>
            {currentTexts.modelManagement.modelInspector}
        </button>
    );

    return (
        <div className='TopNavigationBar'>
            <StateBar/>
            <div className='TopNavigationBarWrapper'>
                <div className='NavigationBarGroupWrapper left'>
                    <div
                        className='Header'
                        onClick={showKeyboardShortcuts}
                    >
                        <img
                            draggable={false}
                            alt={'make-sense'}
                            src={'/make-sense-ico-transparent.png'}
                        />
                        {currentTexts.makeSense}
                    </div>
                    <div className='ActionsDropdownContainer'>
                        <TextButton
                            label={currentTexts.actions.title}
                            onClick={toggleActionsDropdown}
                            externalClassName={'actions-button'}
                        />
                        {showActionsDropdown && <DropDownMenu
                            language={props.language}
                            isVisible={true}
                        />}
                    </div>
                    {props.hasCoreEngine && (
                        <div className='ServicesDropdownContainer services-core'>
                            <TextButton
                                label={currentTexts.modelManagement.coreServices}
                                onClick={() => toggleServicesDropdown('core')}
                                externalClassName={'services-button'}
                            />
                            {activeServicesDropdown === 'core' && (
                                <div className='DropDownMenuContent ServicesDropdown'>
                                    {renderCoreServiceOptions()}
                                </div>
                            )}
                        </div>
                    )}
                    {props.hasExtensionEngine && (
                        <div className='ServicesDropdownContainer services-extension'>
                            <TextButton
                                label={currentTexts.modelManagement.extensionServices}
                                onClick={() => toggleServicesDropdown('extension')}
                                externalClassName={'services-button'}
                            />
                            {activeServicesDropdown === 'extension' && (
                                <div className='DropDownMenuContent ServicesDropdown'>
                                    {renderExtensionServiceOptions()}
                                </div>
                            )}
                        </div>
                    )}
                </div>
                <div className='ProjectNameContainer'>
                    <div className='ProjectName'>{currentTexts.projectName}</div>
                    <div
                        className='ProjectNameInputWrapper'
                        data-value={projectName}
                    >
                        <input
                            type='text'
                            size={1}
                            value={projectName}
                            onChange={onChange}
                            onFocus={onFocus}
                        />
                    </div>
                </div>
                <div className='NavigationBarGroupWrapper right'>
                    <TextButton
                        label={currentTexts.languageToggle}
                        onClick={toggleLanguage}
                        externalClassName={'language-toggle-button'}
                    />
                </div>
            </div>
        </div>
    );
};

const mapDispatchToProps = {
    updateActivePopupTypeAction: updateActivePopupType,
    updateProjectDataAction: updateProjectData,
    updateLanguageAction: updateLanguage,
    updateQueueItemAction: updateQueueItem,
};

const mapStateToProps = (state: AppState) => ({
    projectData: state.general.projectData,
    queueItems: state.queue.items,
    activeQueueItemId: state.queue.activeQueueItemId,
    language: state.general.language,
    hasCoreEngine: !!state.aimodels?.models.some(model => model.modelType === 'core'),
    hasExtensionEngine: !!state.aimodels?.models.some(model => model.modelType === 'extension'),
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(TopNavigationBar);
