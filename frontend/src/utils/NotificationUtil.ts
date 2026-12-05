import {INotification, InferenceResultSummary} from '../store/notifications/types';
import {v4 as uuidv4} from 'uuid';
import {NotificationType} from '../data/enums/NotificationType';
import {NotificationContent} from "../data/info/NotificationsData";
import {Language, LanguageConfig} from "../data/LanguageConfig";
import {store} from "../index";

type InferenceProgressNotification = INotification & Required<Pick<INotification,
    'startTime' | 'currentStep' | 'totalSteps' | 'stepTimes'>>;
type InferenceProgressOptions = Pick<INotification,
    'inferenceModel' | 'inferenceTask' | 'processedUnits' | 'totalUnits' | 'inferenceUnit' | 'modelIndex' | 'modelCount'>;
export type InferenceModelInfo = Pick<INotification,
    'inferenceModel' | 'inferenceTask' | 'inferenceUnit' | 'startTime' | 'modelIndex' | 'modelCount'>;

const outputPhrases = {
    detect: ['个检测框', 'boxes'],
    obb: ['个旋转框', 'oriented boxes'],
    segment: ['个分割区域', 'segmentation regions'],
    depth: ['张深度图', 'depth maps'],
    ocr: ['个文字区域', 'text regions'],
    pose: ['个人体姿态', 'poses'],
    classify: ['个分类结果', 'classifications'],
    track: ['个分割区域', 'segmentation regions'],
    retrieve: ['个分割区域', 'segmentation regions'],
};

export class NotificationUtil {
    public static createErrorNotification(content: NotificationContent): INotification {
        return {
            id: uuidv4(),
            type: NotificationType.ERROR,
            header: content.header,
            description: content.description
        }
    }

    public static createMessageNotification(content: NotificationContent): INotification {
        return {
            id: uuidv4(),
            type: NotificationType.MESSAGE,
            header: content.header,
            description: content.description
        }
    }

    public static createWarningNotification(content: NotificationContent): INotification {
        return {
            id: uuidv4(),
            type: NotificationType.WARNING,
            header: content.header,
            description: content.description
        }
    }

    public static createSuccessNotification(content: NotificationContent): INotification {
        return {
            id: uuidv4(),
            type: NotificationType.SUCCESS, // 修复：使用正确的SUCCESS类型
            header: content.header,
            description: content.description
        }
    }

    public static createInferenceProgressNotification(options: InferenceProgressOptions = {}): InferenceProgressNotification {
        const now = Date.now();
        const language = store.getState().general.language;
        const texts = LanguageConfig[language];
        
        return {
            id: uuidv4(),
            type: NotificationType.INFERENCE,
            header: texts.aiInference.inProgress,
            description: texts.aiInference.processing,
            i18nHeader: 'aiInference.inProgress',
            isInferenceProgress: true,
            ...options,
            currentStep: 0,
            totalSteps: 3,
            stepDescription: '',
            startTime: now,
            stepTimes: {
                stepStartTime: now,
                stepDurations: []
            }
        }
    }

    public static updateInferenceProgress(notification: InferenceProgressNotification, step: number, description: string): InferenceProgressNotification {
        const now = Date.now();
        const newStepTimes = { ...notification.stepTimes };
        const language = store.getState().general.language;
        const texts = LanguageConfig[language];
        
        // 如果是新步骤，记录上一步的耗时
        if (notification.currentStep > 0 && step > notification.currentStep && notification.stepTimes) {
            const lastStepDuration = now - notification.stepTimes.stepStartTime;
            newStepTimes.stepDurations = [...notification.stepTimes.stepDurations, lastStepDuration];
            newStepTimes.stepStartTime = now; // 记录新步骤开始时间
            console.log(`📊 记录步骤 ${notification.currentStep} 耗时: ${(lastStepDuration / 1000).toFixed(2)}s`);
        }

        return {
            ...notification,
            currentStep: step,
            stepDescription: description,
            description: `${texts.aiInference.stepProgress.replace('{current}', step.toString()).replace('{total}', notification.totalSteps?.toString() || '3')}: ${description}`,
            stepTimes: newStepTimes
        }
    }

    public static completeInferenceProgress(notification: InferenceProgressNotification, objectCount: number): InferenceProgressNotification {
        const now = Date.now();
        const finalStepDuration = now - notification.stepTimes.stepStartTime;
        const allStepDurations = [...notification.stepTimes.stepDurations, finalStepDuration];
        
        console.log(`📊 记录最后步骤 ${notification.currentStep} 耗时: ${(finalStepDuration / 1000).toFixed(2)}s`);
        console.log(`📊 所有步骤耗时: [${allStepDurations.map(d => (d / 1000).toFixed(2) + 's').join(', ')}]`);
        
        // 获取国际化文本
        const language = store.getState().general.language;
        const texts = LanguageConfig[language];
        
        return {
            ...notification,
            currentStep: notification.totalSteps,
            stepDescription: texts.aiInference.completedStep,
            description: `${texts.aiInference.detectedObjects.replace('：', '')} ${objectCount}`,
            stepTimes: {
                ...notification.stepTimes,
                stepDurations: allStepDurations,
                totalObjects: objectCount
            }
        }
    }

    public static createInferenceResultNotification(
        summary: InferenceResultSummary,
        {inferenceModel, inferenceTask, inferenceUnit, startTime = Date.now(), modelIndex, modelCount}: InferenceModelInfo,
    ): INotification {
        const texts = LanguageConfig[store.getState().general.language].aiInference;
        const status = summary.unprocessed !== undefined ? 'cancelled'
            : !summary.failed ? 'completed' : summary.succeeded ? 'partial' : 'failed';
        return {
            id: uuidv4(),
            type: status === 'completed' ? NotificationType.SUCCESS
                : status === 'failed' ? NotificationType.ERROR
                    : status === 'partial' ? NotificationType.WARNING : NotificationType.MESSAGE,
            header: texts[status],
            i18nHeader: `aiInference.${status}`,
            description: '',
            inferenceResult: {...summary, elapsedMs: Date.now() - startTime},
            inferenceModel: inferenceModel?.replace(/\.onnx$/i, ''),
            inferenceTask,
            inferenceUnit,
            modelIndex,
            modelCount,
        };
    }

    public static formatInferenceResult(notification: INotification, language: Language): string {
        const {succeeded, failed, unprocessed, skipped, outputCount, reason, elapsedMs} = notification.inferenceResult;
        const zh = language === Language.CHINESE;
        const unit = LanguageConfig[language].aiInference.units[notification.inferenceUnit ?? 'image'];
        const quantity = (count: number) => `${count} ${!zh && count === 1 ? unit.slice(0, -1) : unit}`;
        const parts = zh ? [`成功 ${quantity(succeeded)}`, `失败 ${quantity(failed)}`]
            : [`${quantity(succeeded)} succeeded`, `${quantity(failed)} failed`];
        if (unprocessed !== undefined) parts.push(zh ? `未处理 ${unprocessed} ${unit}` : `${unprocessed} ${unit} unprocessed`);
        if (skipped) parts.push(zh ? `跳过 ${skipped} ${unit}` : `${skipped} ${unit} skipped`);
        const task = notification.inferenceTask;
        if (task && outputCount !== undefined && succeeded > 0) {
            const [zhOutput, enOutput] = outputPhrases[task];
            if (!outputCount && (task === 'detect' || task === 'obb')) parts.push(zh ? '未检出目标' : 'No objects detected');
            else parts.push(zh ? `${task === 'ocr' ? '识别到' : '生成'} ${outputCount} ${zhOutput}`
                : `${outputCount} ${enOutput}`);
        }
        const detail = reason?.trim().replace(/[.。!！?？]+$/, '');
        if (detail) parts.push(zh ? detail.replace(/:\s*/g, '：').replace(/[,;；·]\s*/g, '，') : detail);
        const seconds = (Math.max(0, elapsedMs) / 1000).toFixed(2);
        parts.push(zh ? `耗时 ${seconds} 秒` : `took ${seconds}s`);
        return zh ? `${parts.join('，')}。` : `${parts.join(', ')}.`;
    }
}
