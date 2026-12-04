import React from 'react';
import {act, render, screen} from '@testing-library/react';
import {Provider} from 'react-redux';
import configureStore from '../configureStore';
import {Language} from '../data/LanguageConfig';
import {updateLanguage} from '../store/general/actionCreators';
import {DemoBanner} from './DemoBanner';

jest.mock('./DemoMode', () => ({...jest.requireActual('./DemoMode'), isDemoMode: true}));

it('updates the demo notice and source link when the editor language changes', () => {
    const store = configureStore();
    store.dispatch(updateLanguage(Language.CHINESE));
    render(<Provider store={store}><DemoBanner/></Provider>);

    expect(screen.getByRole('status')).toHaveTextContent('社区版在线演示 · 图片与视频示例');
    expect(screen.getByRole('link', {name: '源代码与许可证'})).toHaveAttribute('href', '/SOURCE.txt');

    act(() => { store.dispatch(updateLanguage(Language.ENGLISH)); });
    expect(screen.getByRole('status')).toHaveTextContent('Community demo · Image and video samples');
    expect(screen.getByRole('link', {name: 'Source code and licenses'})).toHaveAttribute('href', '/SOURCE.txt');
    expect(screen.queryByText(/社区版在线演示/)).not.toBeInTheDocument();
});
