import React from 'react';
import {isDemoMode} from './DemoMode';

export const DemoBanner: React.FC = () => isDemoMode ? <aside className='DemoBanner' role='status'>
    社区版在线演示 · 5 份示例图片 · <a href='/SOURCE.txt' target='_blank' rel='noreferrer'>源代码与许可证</a>
</aside> : null;
