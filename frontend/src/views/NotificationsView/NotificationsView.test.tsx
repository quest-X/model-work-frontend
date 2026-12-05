import React from 'react';
import {act, fireEvent, render} from '@testing-library/react';
import {Language} from '../../data/LanguageConfig';
import {NotificationType} from '../../data/enums/NotificationType';
import {INotification} from '../../store/notifications/types';
import {NotificationsView} from './NotificationsView';
import {NotificationUtil} from '../../utils/NotificationUtil';

jest.mock('../../index', () => ({store: {getState: () => ({general: {language: 'zh'}})}}));

it.each([
    [Language.CHINESE, 'yolo26n：成功 1 张，失败 0 张，生成 3 个检测框，耗时 1.00 秒。'],
    [Language.ENGLISH, 'yolo26n: 1 image succeeded, 0 images failed, 3 boxes, took 1.00s.'],
] as const)('renders the model name with localized result details in %s', (language, expected) => {
    const notification = NotificationUtil.createInferenceResultNotification({succeeded: 1, failed: 0, outputCount: 3},
        {inferenceModel: 'yolo26n.onnx', inferenceTask: 'detect', startTime: Date.now() - 1000});
    const view = render(<NotificationsView queue={[notification]} language={language}
        deleteNotificationByIdAction={jest.fn()}/>);
    expect(view.getByText(expected)).toBeInTheDocument();
});

it.each([
    [{succeeded: 8, failed: 0, outputCount: 0}, '推理完成', '成功 8 帧，失败 0 帧，未检出目标'],
    [{succeeded: 6, failed: 2, outputCount: 9}, '推理部分完成', '成功 6 帧，失败 2 帧，生成 9 个检测框'],
    [{succeeded: 0, failed: 8, reason: '读取失败: 文件为空.'}, '推理失败', '成功 0 帧，失败 8 帧，读取失败：文件为空'],
    [{succeeded: 3, failed: 0, unprocessed: 5}, '推理已停止', '成功 3 帧，失败 0 帧，未处理 5 帧'],
] as const)('renders a video result with explicit success and failure counts', (summary, header, body) => {
    const notification = NotificationUtil.createInferenceResultNotification(summary,
        {inferenceModel: 'yolo26n', inferenceTask: 'detect', inferenceUnit: 'frame', startTime: Date.now() - 1030});
    const view = render(<NotificationsView queue={[notification]} language={Language.CHINESE}
        deleteNotificationByIdAction={jest.fn()}/>);
    expect(view.getByText(header)).toBeInTheDocument();
    expect(view.getByText(`yolo26n：${body}，耗时 1.03 秒。`)).toBeInTheDocument();
});

it.each([
    ['yolo26n-seg', 'segment', '生成 2 个分割区域'],
    ['yolo26n-pose', 'pose', '生成 2 个人体姿态'],
    ['yolo26n-obb', 'obb', '生成 2 个旋转框'],
    ['yolo26n-depth', 'depth', '生成 2 张深度图'],
    ['SAM ViT-B', 'segment', '生成 2 个分割区域'],
    ['PP-OCRv5 Mobile', 'ocr', '识别到 2 个文字区域'],
    ['MNIST-12', 'classify', '生成 2 个分类结果'],
    ['SAM 2 (sam2.1_b)', 'track', '生成 2 个分割区域'],
    ['SAM 2 (sam2.1_b)', 'retrieve', '生成 2 个分割区域'],
] as const)('renders the same counts with %s output wording', (inferenceModel, inferenceTask, output) => {
    const notification = NotificationUtil.createInferenceResultNotification(
        {succeeded: 2, failed: 0, outputCount: 2}, {inferenceModel, inferenceTask});
    const view = render(<NotificationsView queue={[notification]} language={Language.CHINESE}
        deleteNotificationByIdAction={jest.fn()}/>);
    expect(view.getByText(text =>
        text.startsWith(`${inferenceModel}：成功 2 张，失败 0 张，${output}，耗时 `) &&
        /\d+\.\d{2} 秒。$/.test(text),
    )).toBeInTheDocument();
});

it('shows the next model result after dismissing the first', () => {
    const first = NotificationUtil.createInferenceResultNotification({succeeded: 1, failed: 0}, {
        inferenceModel: 'yolo26n-seg', modelCount: 2,
    });
    const second = NotificationUtil.createInferenceResultNotification({succeeded: 0, failed: 1, reason: '无法读取图片'}, {
        inferenceModel: 'yolo26n-depth', modelCount: 2,
    });
    const props = {language: Language.CHINESE, deleteNotificationByIdAction: jest.fn()};
    const view = render(<NotificationsView {...props} queue={[first, second]}/>);
    fireEvent.click(view.getByText(/^yolo26n-seg：成功 1 张，失败 0 张，/));
    fireEvent(view.container.querySelector('.notification-wrapper'),
        Object.assign(new Event('animationend', {bubbles: true}), {animationName: 'animation-out'}));
    expect(props.deleteNotificationByIdAction).toHaveBeenCalledWith(first.id);
    view.rerender(<NotificationsView {...props} queue={[second]}/>);
    expect(view.getByText(/^yolo26n-depth：成功 0 张，失败 1 张，无法读取图片，/)).toBeInTheDocument();
});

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
