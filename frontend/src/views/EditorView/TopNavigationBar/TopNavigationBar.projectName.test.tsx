import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {ProjectType} from '../../../data/enums/ProjectType';
import {QueueItemStatus, QueueItemType} from '../../../store/queue/types';
import {TopNavigationBar} from './TopNavigationBar';

jest.mock('../StateBar/StateBar', () => ({__esModule: true, default: () => null}));

it('keeps each queue item name on selection and renames it only when the project input changes', () => {
    const updateProjectDataAction = jest.fn();
    const updateQueueItemAction = jest.fn();
    const queueItems = [
        {id: 'mimi', name: 'mimi_4723_1', type: QueueItemType.VIDEO,
            status: QueueItemStatus.COMPLETED, uploadedAt: 1},
        {id: 'pose', name: 'coco8-pose', type: QueueItemType.FOLDER,
            status: QueueItemStatus.COMPLETED, uploadedAt: 2},
    ];
    const props = {
        updateActivePopupTypeAction: jest.fn(), updateProjectDataAction,
        updateLanguageAction: jest.fn(), updateQueueItemAction,
        projectData: {type: ProjectType.OBJECT_DETECTION, name: 'mimi_4723_1'},
        queueItems, activeQueueItemId: 'mimi', language: Language.CHINESE,
        hasCoreEngine: false, hasExtensionEngine: false,
    };
    const {rerender} = render(<TopNavigationBar {...props}/>);
    rerender(<TopNavigationBar {...props} activeQueueItemId='pose'
        projectData={{...props.projectData, name: 'coco8-pose'}}/>);

    expect(screen.getByRole('link', {name: '打开 GitHub 仓库'}))
        .toHaveAttribute('href', 'https://github.com/quest-X/model-work-frontend');
    expect(updateQueueItemAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox'), {target: {value: 'My Pose'}});
    expect(updateProjectDataAction).toHaveBeenCalledWith({
        ...props.projectData, name: 'my-pose',
    });
    expect(updateQueueItemAction).toHaveBeenCalledWith('pose', {name: 'my-pose'});
});
