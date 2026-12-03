import React from 'react';
import {render, screen} from '@testing-library/react';
import {Language} from '../../../../../data/LanguageConfig';
import DropDownMenu from '../DropDownMenu';

jest.mock('../../../../../data/info/DropDownMenuData', () => ({
    getDropDownMenuData: () => [{
        children: ['编辑标签', '上传文件', '导入标注', '导出标注'].map(name => ({
            name,
            imageSrc: '',
            imageAlt: '',
            disabled: false,
        })),
    }],
}));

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
});
