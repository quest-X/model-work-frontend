import React, {useEffect, useState} from 'react';
import './LoadDetectionModelPopup.scss';
import {GenericYesNoPopup} from '../GenericYesNoPopup/GenericYesNoPopup';
import {PopupActions} from '../../../logic/actions/PopupActions';
import {AppState} from '../../../store';
import {connect} from 'react-redux';
import {PopupWindowType} from '../../../data/enums/PopupWindowType';
import {GeneralActionTypes} from '../../../store/general/types';
import {updateActivePopupType} from '../../../store/general/actionCreators';
import {submitNewNotification} from '../../../store/notifications/actionCreators';
import {INotification, NotificationsActionType} from '../../../store/notifications/types';
import {NotificationUtil} from '../../../utils/NotificationUtil';
import {NotificationsDataMap} from '../../../data/info/NotificationsData';
import {Notification} from '../../../data/enums/Notification';
import {CSSHelper} from '../../../logic/helpers/CSSHelper';
import {ClipLoader} from 'react-spinners';
import {DetectionAPIDetector} from '../../../ai/DetectionAPIDetector';
import {SegmentationAPIDetector} from '../../../ai/SegmentationAPIDetector';
import {EditorModel} from '../../../staticModels/EditorModel';
import {getSelectedModelFamily, getServerUrl, SEG_MODEL_FAMILIES} from '../CallModelPopup/CallModelPopup';
import {Language, LanguageConfig} from '../../../data/LanguageConfig';

const VARIANT_LABELS: Record<string, string> = {
    'n': 'Nano', 's': 'Small', 'm': 'Medium', 'l': 'Large', 'x': 'Extra Large',
    't': 'Tiny', 'c': 'Compact', 'e': 'Extended'
};

function getVariantLabel(variant: string): string {
    const suffix = variant.replace(/^.*?(\w)$/, '$1');
    return VARIANT_LABELS[suffix] || suffix.toUpperCase();
}

interface IProps {
    updateActivePopupTypeAction: (activePopupType: PopupWindowType) => GeneralActionTypes;
    submitNewNotificationAction: (notification: INotification) => NotificationsActionType;
    language: Language;
}

export const LoadDetectionModelPopup: React.FC<IProps> = ({
    updateActivePopupTypeAction,
    submitNewNotificationAction,
    language,
}) => {
    const texts = LanguageConfig[language];
    const modelFamily = getSelectedModelFamily();
    const serverUrl = getServerUrl();
    const variants = modelFamily?.variants || [];
    const isSegModel = !!modelFamily && SEG_MODEL_FAMILIES.some(f => f.id === modelFamily.id);

    const [selectedVariant, setSelectedVariant] = useState(modelFamily?.defaultVariant || variants[0] || '');
    const [isLoading, setIsLoading] = useState(false);
    const [loadProgress, setLoadProgress] = useState(0);
    const [loadState, setLoadState] = useState('');
    const [loadedModel, setLoadedModel] = useState('');
    const [downloadedModels, setDownloadedModels] = useState<string[]>([]);

    useEffect(() => {
        fetch(`${serverUrl}/health`).then(r => r.json())
            .then(data => { if (data.model) setLoadedModel(data.model.replace(/\.(pt|onnx)$/, '')); })
            .catch(() => undefined);
        fetch(`${serverUrl}/available-models`).then(r => r.json())
            .then(data => {
                if (data.models) setDownloadedModels(data.models.map((m: unknown) =>
                    typeof m === 'string' ? m : (m as { name: string }).name
                ));
            })
            .catch(() => undefined);
    }, [serverUrl]);

    const pollLoadStatus = (): Promise<void> => {
        return new Promise((resolve, reject) => {
            const interval = setInterval(async () => {
                try {
                    const service = isSegModel ? 'segmentation' : 'detection';
                    const res = await fetch(`${serverUrl}/load-status?service=${service}`);
                    if (!res.ok) throw new Error(`${res.status}`);
                    const data = await res.json();
                    setLoadProgress(data.progress || 0);
                    setLoadState(data.state || '');
                    if (data.state === 'ready') {
                        clearInterval(interval);
                        setLoadedModel(data.model?.replace(/\.(pt|onnx)$/, '') || '');
                        resolve();
                    } else if (['error', 'missing_dep', 'not_loaded'].includes(data.state)) {
                        clearInterval(interval);
                        reject(new Error(data.error || texts.loadYoloModel.loadFailed));
                    }
                } catch {
                    clearInterval(interval);
                    reject(new Error(texts.loadYoloModel.connectionFailed));
                }
            }, 500);
        });
    };

    const triggerDetection = () => {
        const baseUrl = serverUrl.replace(/\/+$/, '');
        if (isSegModel) {
            SegmentationAPIDetector.setConfig({url: baseUrl + '/segment', enabled: true});
            EditorModel.lastLoadedModelService = 'segmentation';
        } else {
            DetectionAPIDetector.setConfig({url: baseUrl + '/detect', enabled: true});
            EditorModel.lastLoadedModelService = 'detection';
        }
        window.dispatchEvent(new CustomEvent('opensight:model-loaded'));
        PopupActions.close();
    };

    const onAccept = async () => {
        if (!selectedVariant) return;
        setIsLoading(true);
        setLoadProgress(0);
        setLoadState('downloading');
        try {
            const res = await fetch(`${serverUrl}/load-model`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    model: `${selectedVariant}.pt`,
                    service: isSegModel ? 'segmentation' : 'detection',
                }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.detail || res.statusText);
            }
            await pollLoadStatus();
            triggerDetection();
        } catch (e) {
            setIsLoading(false);
            setLoadState('');
            const base = NotificationsDataMap[Notification.MODEL_DOWNLOAD_ERROR];
            const errMsg = (e as Error)?.message?.trim();
            submitNewNotificationAction(NotificationUtil.createErrorNotification({
                header: base.header,
                description: errMsg || base.description,
            }));
        }
    };

    const onReject = () => {
        updateActivePopupTypeAction(PopupWindowType.CALL_MODEL);
    };

    const renderOptions = () => (
        <div className='options'>
            {variants.map((variant) => {
                const isActive = loadedModel === variant;
                const isDownloaded = downloadedModels.includes(variant);
                const classes = `options-item${isActive ? ' active' : isDownloaded ? ' downloaded' : ''}`;
                return (
                    <div
                        className={classes}
                        onClick={() => setSelectedVariant(variant)}
                        key={variant}
                    >
                        <img
                            draggable={false}
                            src={variant === selectedVariant ? 'ico/checkbox-checked.png' : 'ico/checkbox-unchecked.png'}
                            alt={variant === selectedVariant ? 'checked' : 'unchecked'}
                        />
                        <span className='variant-name'>{variant} ({getVariantLabel(variant)})</span>
                        {isActive && <span className='status-badge active-badge'>{texts.loadYoloModel.active}</span>}
                        {!isActive && isDownloaded && <span className='status-badge downloaded-badge'>{texts.loadYoloModel.downloaded}</span>}
                    </div>
                );
            })}
        </div>
    );

    const stateLabels: Record<string, string> = {
        downloading: texts.loadYoloModel.downloading,
        loading: texts.loadYoloModel.loading,
        ready: texts.loadYoloModel.ready,
        error: texts.loadYoloModel.errorState,
    };

    const renderLoader = () => (
        <div className='loader'>
            <ClipLoader size={40} color={CSSHelper.getLeadingColor()} loading={true}/>
            <div className='progress-info'>
                <p className='progress-text'>{stateLabels[loadState] || texts.loadYoloModel.preparing} {loadProgress}%</p>
                <div className='progress-bar'>
                    <div className='progress-fill' style={{width: `${loadProgress}%`}}/>
                </div>
            </div>
        </div>
    );

    const renderContent = () => (
        <div className='load-detection-model-popup'>
            <div className='right-container'>
                {isLoading && renderLoader()}
                {!isLoading && (
                    <div className='message'>
                        {texts.loadYoloModel.officialMessage.replace('{name}', modelFamily?.name || 'YOLO')}
                    </div>
                )}
                {!isLoading && renderOptions()}
            </div>
        </div>
    );

    const title = modelFamily
        ? texts.loadYoloModel.title.replace('{model}', modelFamily.name.split('/')[1]?.toUpperCase() || modelFamily.id)
        : texts.loadYoloModel.titleFallback;

    return (
        <GenericYesNoPopup
            title={title}
            renderContent={renderContent}
            disableAcceptButton={isLoading || !selectedVariant}
            acceptLabel={texts.loadYoloModel.acceptLabel}
            onAccept={onAccept}
            rejectLabel={texts.loadYoloModel.rejectLabel}
            onReject={onReject}
        />
    );
};

const mapDispatchToProps = {
    updateActivePopupTypeAction: updateActivePopupType,
    submitNewNotificationAction: submitNewNotification,
};

const mapStateToProps = (state: AppState) => ({
    language: state.general.language,
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(LoadDetectionModelPopup);
