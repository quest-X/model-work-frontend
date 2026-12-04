import React from 'react';
import {act, fireEvent, render} from '@testing-library/react';
import {Language} from '../../data/LanguageConfig';
import {NotificationType} from '../../data/enums/NotificationType';
import {INotification} from '../../store/notifications/types';
import {NotificationsView} from './NotificationsView';

jest.mock('../../index', () => ({store: {getState: () => ({general: {language: 'zh'}})}}));

it('uses completed step durations, even before the first clock tick, and freezes the total', () => {
    jest.useFakeTimers();
    try {
        const props = {language: Language.CHINESE, deleteNotificationByIdAction: jest.fn()};
        const view = render(<NotificationsView {...props} queue={[]}/>);
        act(() => { jest.advanceTimersByTime(250); });
        const notification: INotification = {
            id: 'fast-inference', type: NotificationType.INFERENCE, header: '', description: '',
            isInferenceProgress: true, currentStep: 3, totalSteps: 3, startTime: Date.now(),
            stepTimes: {stepStartTime: Date.now(), stepDurations: [10, 200, 10], totalObjects: 5},
        };
        view.rerender(<NotificationsView {...props} queue={[notification]}/>);
        expect(view.container.querySelector('.summary-value')).toHaveTextContent('0.22s');
        act(() => { jest.advanceTimersByTime(5000); });
        expect(view.container.querySelector('.summary-value')).toHaveTextContent('0.22s');
    } finally {
        jest.useRealTimers();
    }
});

it('keeps the compact progress layout and uses actual batch counts', () => {
    const deleteNotificationByIdAction = jest.fn();
    const base: INotification = {
        id: 'sam', type: NotificationType.INFERENCE, header: 'AI 推理中', description: '',
        i18nHeader: 'aiInference.inProgress', isInferenceProgress: true,
        inferenceModel: 'SAM ViT-B', inferenceTask: 'segment', inferenceUnit: 'frame',
        currentStep: 0, totalSteps: 3,
    };
    const view = render(<NotificationsView language={Language.CHINESE}
        deleteNotificationByIdAction={deleteNotificationByIdAction} queue={[base]}/>);
    expect(view.getByText('AI 推理中')).toBeInTheDocument();
    expect(view.queryByText('SAM ViT-B(实例分割)')).not.toBeInTheDocument();
    expect(view.getByText('正在处理')).toBeInTheDocument();
    expect(view.container.querySelector('.progress-fill')).toHaveClass('indeterminate');
    expect(view.queryByText('步骤 1/3')).not.toBeInTheDocument();
    const wrapper = view.container.querySelector('.notification-wrapper');
    expect(wrapper).not.toBeNull();
    if (wrapper) fireEvent.click(wrapper);
    expect(deleteNotificationByIdAction).not.toHaveBeenCalled();

    view.rerender(<NotificationsView language={Language.CHINESE}
        deleteNotificationByIdAction={deleteNotificationByIdAction} queue={[{
            ...base, currentStep: 2, stepDescription: '推理中', processedUnits: 55, totalUnits: 128,
        }]}/>);
    expect(view.getByText('推理中 (55/128)')).toBeInTheDocument();
    expect(view.getByText('步骤 2/3')).toBeInTheDocument();
    expect(view.container.querySelector('.progress-fill')).not.toHaveClass('indeterminate');
    expect(view.container.querySelector('.progress-fill')).toHaveStyle('width: 42.96875%');

    view.rerender(<NotificationsView language={Language.CHINESE}
        deleteNotificationByIdAction={deleteNotificationByIdAction} queue={[{
            ...base, currentStep: 2, stepDescription: '目标跟踪中 (55/128)',
            processedUnits: 55, totalUnits: 128,
        }]}/>);
    expect(view.getByText('目标跟踪中 (55/128)')).toBeInTheDocument();

    view.rerender(<NotificationsView language={Language.ENGLISH}
        deleteNotificationByIdAction={deleteNotificationByIdAction} queue={[base]}/>);
    expect(view.getByText('AI Inference in Progress')).toBeInTheDocument();
    expect(view.queryByText('SAM ViT-B(Instance Segmentation)')).not.toBeInTheDocument();
});
