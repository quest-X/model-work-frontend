export type BrowserModelStage = 'download' | 'load' | 'prepare' | 'encode' | 'infer';

export const BROWSER_MODEL_STAGE_EVENT = 'opensight:browser-model-stage';

export const reportBrowserModelStage = (stage: BrowserModelStage): void => {
    window.dispatchEvent(new CustomEvent(BROWSER_MODEL_STAGE_EVENT, {detail: stage}));
};

export function yieldToBrowser(): Promise<void> {
    const scheduler = (globalThis as typeof globalThis & {
        scheduler?: {postTask: (run: () => void, options: {priority: 'background'}) => Promise<void>};
    }).scheduler;
    return scheduler?.postTask(() => undefined, {priority: 'background'})
        ?? new Promise(resolve => setTimeout(resolve, 16));
}
