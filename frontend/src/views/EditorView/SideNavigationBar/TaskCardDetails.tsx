import React from 'react';
import {QueueItemType} from '../../../store/queue/types';
import './QueueList/QueueList.scss';

interface Props {
    name: string;
    type: QueueItemType;
    thumbnail?: string;
    status: React.ReactNode;
    statusClassName?: string;
    statusTitle?: string;
}

const typeIcon: Record<QueueItemType, string> = {
    [QueueItemType.VIDEO]: '/ico/pictures.png',
    [QueueItemType.IMAGE]: '/ico/camera.png',
    [QueueItemType.FOLDER]: '/ico/files.png',
};

export const TaskCardDetails: React.FC<Props> = (
    {name, type, thumbnail, status, statusClassName = 'status-completed', statusTitle},
) => <>
    <span className='card-thumbnail'>
        <img className={thumbnail ? undefined : 'type-icon-fallback'}
            src={thumbnail || typeIcon[type]} alt='' draggable={false} loading='lazy' decoding='async'/>
        <img className='type-badge' src={typeIcon[type]} alt='' draggable={false}/>
    </span>
    <span className='card-info'>
        <span className='card-name'>{name}</span>
        <span className={`card-status ${statusClassName}`} title={statusTitle}>{status}</span>
    </span>
</>;
