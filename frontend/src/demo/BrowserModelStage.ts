export type BrowserModelStage = 'download' | 'load' | 'prepare' | 'infer';

export const BROWSER_MODEL_STAGE_EVENT = 'opensight:browser-model-stage';

export const reportBrowserModelStage = (stage: BrowserModelStage): void => {
    window.dispatchEvent(new CustomEvent(BROWSER_MODEL_STAGE_EVENT, {detail: stage}));
};
