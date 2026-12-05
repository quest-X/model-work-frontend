import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {PopupWindowType} from '../../../../../data/enums/PopupWindowType';
import {Language} from '../../../../../data/LanguageConfig';
import {store} from '../../../../../index';
import DropDownMenu from '../DropDownMenu';

jest.mock('../../../../../demo/DemoMode', () => ({
    ...jest.requireActual('../../../../../demo/DemoMode'),
    isDemoMode: false,
}));
const mockDemo = jest.requireMock<{isDemoMode: boolean}>('../../../../../demo/DemoMode');

describe('DropDownMenu', () => {
    const actions = ['编辑标签', '上传文件', '导入标注', '导出标注'];

    it('renders community actions enabled by default', () => {
        render(<DropDownMenu language={Language.CHINESE}/>);
        for (const name of actions) {
            expect(screen.getByText(name).closest('button')).toBeEnabled();
        }
    });

    it('disables every action when forceDisabled is set', () => {
        render(<DropDownMenu language={Language.CHINESE} forceDisabled/>);
        for (const name of actions) {
            expect(screen.getByText(name).closest('button')).toBeDisabled();
        }
    });

    it.each([
        [Language.CHINESE, '推理系统', '透视'],
        [Language.ENGLISH, 'Inference System', 'Inspect'],
    ])('opens available self-hosted model tools from Actions in %s', (language, inference, inspector) => {
        const {rerender} = render(<DropDownMenu language={language} hasCoreEngine/>);

        expect(screen.queryByText(inspector, {exact: true})).not.toBeInTheDocument();
        fireEvent.click(screen.getByText(inference, {exact: true}));
        expect(store.getState().general.activePopupType).toBe(PopupWindowType.CALL_MODEL);

        rerender(<DropDownMenu language={language} hasExtensionEngine/>);
        expect(screen.queryByText(inference, {exact: true})).not.toBeInTheDocument();
        fireEvent.click(screen.getByText(inspector, {exact: true}));
        expect(store.getState().general.activePopupType).toBe(PopupWindowType.MODEL_INSPECTOR);
    });

    it.each([
        [Language.CHINESE, '推理系统', '透视'],
        [Language.ENGLISH, 'Inference System', 'Inspect'],
    ])('opens the available inference system from the demo Actions menu in %s', (language, inference, inspector) => {
        mockDemo.isDemoMode = true;
        try {
            render(<DropDownMenu language={language} hasCoreEngine hasExtensionEngine/>);
            fireEvent.click(screen.getByText(inference, {exact: true}));
            expect(store.getState().general.activePopupType).toBe(PopupWindowType.CALL_MODEL);
            expect(screen.queryByText(inspector, {exact: true})).not.toBeInTheDocument();
        } finally {
            mockDemo.isDemoMode = false;
        }
    });
});
