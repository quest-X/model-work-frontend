import React from 'react';
import {useSelector} from 'react-redux';
import {Language} from '../data/LanguageConfig';
import {AppState} from '../store';
import {isDemoMode} from './DemoMode';

export const DemoBanner: React.FC = () => {
    const zh = useSelector((state: AppState) => state.general.language) === Language.CHINESE;

    return isDemoMode ? <aside className='DemoBanner' role='status'>
        {zh ? '社区版在线演示 · 图片与视频示例' : 'Community demo · Image and video samples'}
        {' · '}
        <a href='/SOURCE.txt' target='_blank' rel='noreferrer'>
            {zh ? '源代码与许可证' : 'Source code and licenses'}
        </a>
    </aside> : null;
};
