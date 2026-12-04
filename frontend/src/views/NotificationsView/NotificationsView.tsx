import React, {useState} from 'react';
import './NotificationsView.scss';
import {AppState} from '../../store';
import {connect} from 'react-redux';
import classNames from 'classnames';
import {get} from 'lodash';
import {deleteNotificationById} from '../../store/notifications/actionCreators';
import {INotification} from '../../store/notifications/types';
import {NotificationType} from '../../data/enums/NotificationType';
import {Language, LanguageConfig, LanguageTexts} from '../../data/LanguageConfig';

/** Resolve a dot-path like "notifications.detectionCompleted" from LanguageTexts */
function resolveI18n(texts: LanguageTexts, path: string, params?: Record<string, string>): string {
    const value: unknown = get(texts, path.split('.'));
    if (typeof value !== 'string') return path;
    let translated = value;
    if (params) {
        for (const [k, v] of Object.entries(params)) {
            translated = translated.replace(`{${k}}`, v);
        }
    }
    return translated;
}

interface IProps {
    deleteNotificationByIdAction: typeof deleteNotificationById
    queue: INotification[]
    language: Language
}

enum NotificationState {
    IN = 'IN',
    DISPLAY = 'DISPLAY',
    OUT = 'OUT',
    IDLE = 'IDLE'
}

enum Animation {
    IN = 'animation-in',
    DISPLAY = 'animation-display',
    OUT = 'animation-out'
}

export const NotificationsView: React.FC<IProps> = (props) => {
    const [ notificationState, setNotificationState ] = useState(NotificationState.IDLE);

    if (props.queue.length > 0 && notificationState === NotificationState.IDLE) {
        setNotificationState(NotificationState.IN)
    }

    const notification: INotification | undefined = props.queue[0]

    const onClose = () => {
        setNotificationState(NotificationState.OUT)
    }

    const onAnimationEnd = (event: React.AnimationEvent<HTMLDivElement>) => {
        switch (event.animationName) {
            case Animation.IN:
                setNotificationState(NotificationState.DISPLAY)
                break
            case Animation.DISPLAY:
                // 推理进度通知保持显示，直到任务结束或取消。
                if (notification?.isInferenceProgress) {
                    // 不做任何事，保持 DISPLAY 状态
                } else {
                    setNotificationState(NotificationState.OUT)
                }
                break
            case Animation.OUT:
                if (notification) props.deleteNotificationByIdAction(notification.id)
                setNotificationState(NotificationState.IDLE)
                break
        }
    }

    const getNotificationWrapperClassName = () => {
        return classNames('notification-wrapper', {
            'inference-wrapper': notification?.isInferenceProgress,
            'in': notificationState === NotificationState.IN,
            'display': notificationState === NotificationState.DISPLAY,
            'out': notificationState === NotificationState.OUT
        })
    }

    const getNotificationClassName = () => {
        return classNames('notification', {
            'error': notification.type === NotificationType.ERROR,
            'success': notification.type === NotificationType.SUCCESS,
            'message': notification.type === NotificationType.MESSAGE,
            'warning': notification.type === NotificationType.WARNING,
            'inference': notification.type === NotificationType.INFERENCE
        })
    }

    // The notification variants share one shell but have independent progress and result states.
    // eslint-disable-next-line complexity
    const renderNotification = () => {
        // 防御：通知可能在动画期间被删除，queue 已空但 state 未回到 IDLE
        if (!notification) {
            setNotificationState(NotificationState.IDLE);
            return null;
        }

        // 获取国际化文本
        const texts = LanguageConfig[props.language];

        // Resolve i18n keys at render time so language switches are instant
        const header = notification.i18nHeader
            ? resolveI18n(texts, notification.i18nHeader, notification.i18nParams)
            : notification.header;
        const description = notification.i18nDescription
            ? resolveI18n(texts, notification.i18nDescription, notification.i18nParams)
            : notification.description;
        const hasUnitProgress = Number.isFinite(notification.processedUnits) &&
            Number.isFinite(notification.totalUnits) && (notification.totalUnits ?? 0) > 0;
        const unitProgress = hasUnitProgress
            ? Math.min(1, Math.max(0, (notification.processedUnits ?? 0) / (notification.totalUnits ?? 1)))
            : 0;
        const modelName = notification.inferenceModel
            ? `${notification.inferenceModel}${notification.inferenceTask
                ? `(${texts.aiInference.taskTypes[notification.inferenceTask]})` : ''}`
            : texts.aiInference.preparingModel;
        const modelPosition = notification.modelIndex && notification.modelCount && notification.modelCount > 1
            ? ` · ${texts.aiInference.modelProgress.replace('{current}', String(notification.modelIndex))
                .replace('{total}', String(notification.modelCount))}` : '';

        return(
            notification && <div
                className={getNotificationWrapperClassName()}
                key={notification.id}
                onAnimationEnd={onAnimationEnd}
                onClick={notification.isInferenceProgress ? undefined : onClose}
            >
                <div className={getNotificationClassName()}>
                    <div className='header'>
                        {header}
                    </div>
                    <div className='content'>
                        {notification.isInferenceProgress ? (
                            <div className='inference-progress'>
                                <div className='step-info'>
                                    <div className='model-name'>{modelName}{modelPosition}</div>
                                    <div className='step-counter'>
                                        {(notification.currentStep ?? 0) > 0 && texts.aiInference.stepProgress
                                                .replace('{current}', notification.currentStep?.toString() || '1')
                                                .replace('{total}', notification.totalSteps?.toString() || '3')}
                                    </div>
                                </div>
                                <div className='step-description'>
                                    {(notification.currentStep ?? 0) > 0
                                        ? notification.stepDescription
                                        : notification.stepDescription || texts.aiInference.processing}
                                    {hasUnitProgress && ` · ${notification.processedUnits}/${notification.totalUnits} ${
                                        texts.aiInference.units[notification.inferenceUnit ?? 'image']}`}
                                </div>
                                <div className='progress-bar'>
                                    <div
                                        className={`progress-fill${hasUnitProgress ? '' : ' indeterminate'}`}
                                        style={hasUnitProgress ? {width: `${unitProgress * 100}%`} : undefined}
                                    />
                                </div>
                                <div className='steps-list'>
                                    {(['preprocessing', 'inference', 'postprocessing'] as const).map((step, index) => (
                                        <div key={step} className={`step ${notification.currentStep > index + 1 ? 'completed' : notification.currentStep === index + 1 ? 'active' : 'pending'}`}>
                                            <span className='step-name'>
                                                {index + 1}. {texts.aiInference.steps[step]}
                                            </span>
                                            {notification.stepTimes?.stepDurations && notification.stepTimes.stepDurations.length > index && (
                                                <span className='step-time'>
                                                    {(notification.stepTimes.stepDurations[index] / 1000).toFixed(2)}s
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                {notification.stepTimes?.totalObjects !== undefined && (
                                    <div className='summary-info'>
                                        <div className='summary-item'>
                                            <span className='summary-label'>{texts.aiInference.totalTime}</span>
                                            <span className='summary-value'>
                                                {(notification.stepTimes.stepDurations.reduce((sum, duration) => sum + duration, 0) / 1000).toFixed(2)}s
                                            </span>
                                        </div>
                                        <div className='summary-item'>
                                            <span className='summary-label'>{texts.aiInference.detectedObjects}</span>
                                            <span className='summary-value'>
                                                {notification.stepTimes.totalObjects}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            description
                        )}
                    </div>
                    <div className='loader'/>
                </div>
            </div>
        )
    }

    return(notificationState !== NotificationState.IDLE ? renderNotification() : null)
}

const mapDispatchToProps = {
    deleteNotificationByIdAction: deleteNotificationById
};

const mapStateToProps = (state: AppState) => ({
    queue: state.notifications.queue,
    language: state.general.language
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(NotificationsView);
