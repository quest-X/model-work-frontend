import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { connect } from 'react-redux';
import classNames from 'classnames';
import { useDropzone } from 'react-dropzone';
import { AppState } from '../../../../store';
import {
    QueueItem,
    QueueItemType,
    QueueItemStatus,
} from '../../../../store/queue/types';
import { ImageData } from '../../../../store/labels/types';
import { removeQueueItem } from '../../../../store/queue/actionCreators';
import { updateImageData } from '../../../../store/labels/actionCreators';
import { QueueActions } from '../../../../logic/actions/QueueActions';
import { ImageRepository } from '../../../../logic/imageRepository/ImageRepository';
import {LabelsSelector} from '../../../../store/selectors/LabelsSelector';
import {Language, LanguageConfig} from '../../../../data/LanguageConfig';
import {getQueueItemDisplayName} from '../../../../utils/QueueDisplayNameUtil';
import {store} from '../../../../index';
import {isDemoMode} from '../../../../demo/DemoMode';
import {demoHistoryExamples, getDemoExampleName, getDemoExampleThumbnail, openDemoExample, seedDemoExamples} from '../../../../demo/DemoExamples';
import './QueueList.scss';

// ============ QueueItemCard ============

interface CardProps {
    item: QueueItem;
    isActive: boolean;
    language: Language;
    onSelect: (item: QueueItem) => void;
    onDelete?: (itemId: string) => void;
    nameOverride?: string;
    statusOverride?: string;
}

const typeIconMap: Record<QueueItemType, string> = {
    [QueueItemType.VIDEO]: '/ico/pictures.png',
    [QueueItemType.IMAGE]: '/ico/camera.png',
    [QueueItemType.FOLDER]: '/ico/files.png',
};

const QueueItemCard: React.FC<CardProps> = React.memo(function QueueItemCard({ item, isActive, language, onSelect, onDelete, nameOverride, statusOverride }: CardProps) {
    const texts = LanguageConfig[language];
    const displayName = getQueueItemDisplayName(nameOverride ? {...item, name: nameOverride} : item, texts);
    const statusLabels: Record<QueueItemStatus, { className: string; label: string }> = {
        [QueueItemStatus.PENDING]:    { className: 'status-pending',    label: texts.queueStatus.pending },
        [QueueItemStatus.PROCESSING]: { className: 'status-processing', label: texts.queueStatus.processing },
        [QueueItemStatus.COMPLETED]:  { className: 'status-completed',  label: texts.queueStatus.completed },
        [QueueItemStatus.ERROR]:      { className: 'status-error',      label: texts.queueStatus.error },
    };
    const statusInfo = statusLabels[item.status];

    return (
        <div
            className={classNames('queue-item-card', { 'active': isActive })}
            data-queue-item-id={item.id}
            onClick={() => onSelect(item)}
            title={item.error || displayName}
        >
            <div className='card-thumbnail'>
                {item.thumbnail ? (
                    <img src={item.thumbnail} alt={displayName} draggable={false} />
                ) : (
                    <img
                        className='type-icon-fallback'
                        src={typeIconMap[item.type]}
                        alt={item.type}
                        draggable={false}
                    />
                )}
                <img
                    className='type-badge'
                    src={typeIconMap[item.type]}
                    alt={item.type}
                    draggable={false}
                />
            </div>

            <div className='card-info'>
                <span className='card-name'>{displayName}</span>
                <span className={classNames('card-status', statusInfo.className)}>
                    {statusOverride || statusInfo.label}
                </span>
            </div>

            {onDelete && <div
                className='card-delete-btn'
                onClick={(e) => {
                    e.stopPropagation();
                    onDelete(item.id);
                }}
                title={texts.delete}
            >
                ✕
            </div>}
        </div>
    );
});

// ============ QueueList ============

interface IProps {
    items: QueueItem[];
    activeQueueItemId: string | null;
    language: Language;
    removeQueueItemAction: (itemId: string) => void;
    updateImageDataAction: (imageData: ImageData[]) => void;
}

const QueueList: React.FC<IProps> = ({
    items,
    activeQueueItemId,
    language,
    removeQueueItemAction,
    updateImageDataAction,
}) => {
    const texts = LanguageConfig[language];
    const zh = language === Language.CHINESE;
    const [exampleStatus, setExampleStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [exampleError, setExampleError] = useState<string | null>(null);
    const [openingExampleId, setOpeningExampleId] = useState<string | null>(null);

    useEffect(() => {
        if (!isDemoMode) return undefined;
        let active = true;
        void seedDemoExamples({forCurrentQueue: true}).then(() => {
            if (active) setExampleStatus('ready');
        }).catch(() => {
            if (active) setExampleStatus('error');
        });
        return () => { active = false; };
    }, []);

    // Existing browser state may still contain IDs duplicated by an earlier restore.
    const visibleItems = useMemo(() => {
        const ids = new Set<string>();
        return items.filter(item => {
            if (isDemoMode && (item.id === 'demo-semantics' || item.id === 'demo-classify')) return false;
            if (ids.has(item.id)) return false;
            ids.add(item.id);
            return true;
        });
    }, [items]);
    const availableExamples = useMemo(() => isDemoMode
        ? demoHistoryExamples.filter(sample => !visibleItems.some(item => item.id === sample.id)) : [], [visibleItems]);

    const handleExampleSelect = async (sample: typeof demoHistoryExamples[number]) => {
        if (openingExampleId) return;
        setOpeningExampleId(sample.id);
        setExampleError(null);
        try {
            await openDemoExample(sample);
        } catch (cause) {
            setExampleError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setOpeningExampleId(null);
        }
    };

    const onDrop = useCallback((files: File[]) => {
        if (files.length === 0) return;
        window.dispatchEvent(new CustomEvent('opensight:drop-files', { detail: files }));
    }, []);

    const { getRootProps, isDragActive } = useDropzone({
        onDrop,
        noClick: true,
        noKeyboard: true,
        accept: {
            'image/*': ['.jpeg', '.png', '.jpg'],
            'video/*': ['.mp4', '.mov', '.avi', '.webm'],
            // 标注/数据集包 — handleFileDrop（EditorContainer）会拦截并转发到导入标注弹窗
            'application/json': ['.json'],
            'text/plain': ['.txt'],
            'application/xml': ['.xml'],
            'text/xml': ['.xml'],
            'application/zip': ['.zip'],
            'application/x-zip-compressed': ['.zip'],
            'application/octet-stream': ['.zip'],
        },
    });

    const handleItemSelect = useCallback((item: QueueItem) => {
        if (item.id === store.getState().queue.activeQueueItemId) return;
        if (item.status === QueueItemStatus.PROCESSING) return;
        QueueActions.switchToQueueItem(item, LabelsSelector.getImagesData());
    }, []);

    const handleItemDelete = useCallback((itemId: string) => {
        if (itemId === store.getState().queue.activeQueueItemId) {
            ImageRepository.clearCurrentDisplay();
            updateImageDataAction([]);
        }
        removeQueueItemAction(itemId);
    }, [removeQueueItemAction, updateImageDataAction]);

    const isLoadingExamples = isDemoMode && exampleStatus === 'loading' && visibleItems.length === 0;
    return (
        <div {...getRootProps({ className: classNames('queue-list', { 'drag-over': isDragActive }) })}>
            {isDemoMode && exampleStatus === 'error' && <p className='queue-list-message' role='alert'>
                {zh ? '示例数据暂时无法载入' : 'Demo examples could not load'}
            </p>}
            {exampleError && <p className='queue-list-message' role='alert'>{exampleError}</p>}
            {isDragActive && (
                <div className='queue-drop-overlay'>
                    <img src='/ico/box-opened.png' alt='drop' draggable={false} />
                    <p>{texts.queueEmptyHint}</p>
                </div>
            )}
            {!isLoadingExamples && !isDragActive && visibleItems.length === 0 && availableExamples.length === 0 ? (
                <div key='queue-empty' className='queue-list-empty'>
                    <img src='/ico/box-opened.png' alt='empty' draggable={false} />
                    <p>{texts.queueEmpty}</p>
                    <p className='queue-list-empty-hint'>{texts.queueEmptyHint}</p>
                </div>
            ) : !isDragActive ? (
                <div key='queue-items' className='queue-list-scroll'>
                    {isLoadingExamples &&
                        <p className='queue-list-message' role='status'>{zh ? '正在载入示例…' : 'Loading examples…'}</p>}
                    {visibleItems.map(item => {
                        const demoName = isDemoMode ? getDemoExampleName(item.id, zh) : undefined;
                        return <QueueItemCard
                            key={item.id}
                            item={isDemoMode && getDemoExampleThumbnail(item.id) ? {
                                ...item, thumbnail: getDemoExampleThumbnail(item.id),
                            } : item}
                            isActive={item.id === activeQueueItemId}
                            language={language}
                            onSelect={handleItemSelect}
                            onDelete={demoName ? undefined : handleItemDelete}
                            nameOverride={demoName}
                        />;
                    })}
                    {availableExamples.map(sample => <QueueItemCard
                        key={sample.id}
                        item={{id: sample.id, name: sample.name,
                            type: sample.kind === 'video' ? QueueItemType.VIDEO : QueueItemType.FOLDER,
                            status: QueueItemStatus.PENDING, uploadedAt: 0,
                            thumbnail: getDemoExampleThumbnail(sample.id)}}
                        isActive={false}
                        language={language}
                        onSelect={() => void handleExampleSelect(sample)}
                        nameOverride={getDemoExampleName(sample.id, zh)}
                        statusOverride={zh ? '示例' : 'Example'}
                    />)}
                </div>
            ) : null}
        </div>
    );
};

const mapStateToProps = (state: AppState) => ({
    items: state.queue?.items || [],
    activeQueueItemId: state.queue?.activeQueueItemId || null,
    language: state.general.language,
});

const mapDispatchToProps = {
    removeQueueItemAction: removeQueueItem,
    updateImageDataAction: updateImageData,
};

export default connect(mapStateToProps, mapDispatchToProps)(QueueList);
