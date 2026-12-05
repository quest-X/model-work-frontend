import React from 'react';
import {Language} from '../../../data/LanguageConfig';

export const TaskEditTime = ({lastEditedAt, language}: {lastEditedAt?: number; language: Language}) => {
    const zh = language === Language.CHINESE;
    const edited = new Date(lastEditedAt ?? NaN);
    if (!Number.isFinite(edited.getTime())) return <>{zh ? '暂无编辑时间' : 'No edit time recorded'}</>;

    return <>
        {zh ? '最近编辑' : 'Last edited'}{' '}
        <time dateTime={edited.toISOString()}>{edited.toLocaleString(zh ? 'zh-CN' : 'en-US', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        })}</time>
    </>;
};
