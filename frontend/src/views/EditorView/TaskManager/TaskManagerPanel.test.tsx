import React from 'react';
import {fireEvent, render} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {TaskManagerPanelComponent} from './TaskManagerPanel';

jest.mock('../../../utils/DefaultBackendUrl', () => ({
    ...jest.requireActual('../../../utils/DefaultBackendUrl'),
    getEngineBaseUrl: () => 'https://core.test/core_service',
}));

jest.mock('../../../services/TaskTracker', () => ({
    TaskTracker: {cancelById: jest.fn()},
}));

const jsonResponse = (body: unknown): Response => ({
    ok: true,
    status: 200,
    json: jest.fn().mockResolvedValue(body),
} as unknown as Response);

describe('TaskManagerPanel', () => {
    it('closes from outside or Escape without rendering an X button', () => {
        global.fetch = jest.fn().mockResolvedValue(jsonResponse({}));
        const onClose = jest.fn();
        const {container} = render(<TaskManagerPanelComponent
            tasks={[]}
            language={Language.CHINESE}
            onClose={onClose}
        />);

        expect(container.querySelector('.TaskManagerPanel__close')).not.toBeInTheDocument();
        fireEvent.mouseDown(container.querySelector('.TaskManagerPanel') as HTMLElement);
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.mouseDown(document.body);
        expect(onClose).toHaveBeenCalledTimes(1);
        fireEvent.keyDown(window, {key: 'Escape'});
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});
