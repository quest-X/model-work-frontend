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
import {isDemoMode} from '../../../demo/DemoMode';

const COMMUNITY_REPOSITORY_URL = 'https://github.com/quest-X/model-work-frontend';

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

export const TopNavigationBar: React.FC<IProps> = (props) => {
    const currentTexts = LanguageConfig[props.language];
    const projectName = props.projectData.name;
    const [showActionsDropdown, setShowActionsDropdown] = useState(false);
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

    const toggleLanguage = () => {
        const newLanguage = props.language === Language.CHINESE ? Language.ENGLISH : Language.CHINESE;
        props.updateLanguageAction(newLanguage);
    };

    const toggleActionsDropdown = () => setShowActionsDropdown(visible => !visible);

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
                            hasCoreEngine={props.hasCoreEngine}
                            hasExtensionEngine={props.hasExtensionEngine}
                        />}
                    </div>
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
                    {isDemoMode && <a
                        className='GitHubRepositoryLink'
                        href={COMMUNITY_REPOSITORY_URL}
                        target='_blank'
                        rel='noopener noreferrer'
                        aria-label={props.language === Language.CHINESE ? '打开 GitHub 仓库' : 'Open GitHub repository'}
                        title={props.language === Language.CHINESE ? '打开 GitHub 仓库' : 'Open GitHub repository'}
                    >
                        <img src='/ico/github-logo.png' alt='' aria-hidden='true'/>
                    </a>}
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
