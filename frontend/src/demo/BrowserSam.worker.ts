import {predictWithBrowserSam, prepareBrowserSam} from './BrowserSam';
import type {BrowserSamPrompt} from './BrowserSam';
import type {BrowserModelStage} from './BrowserModelStage';

let queue = Promise.resolve();

self.onmessage = ({data}: MessageEvent<{id: number; blob: Blob; prompt?: BrowserSamPrompt; preferWebGpu?: boolean}>) => {
    queue = queue.then(async () => {
        try {
            const onStage = (stage: BrowserModelStage) => self.postMessage({id: data.id, stage});
            if (data.prompt) {
                const results = await predictWithBrowserSam(data.blob, data.prompt, onStage, data.preferWebGpu);
                self.postMessage({id: data.id, results});
            } else {
                await prepareBrowserSam(data.blob, onStage, data.preferWebGpu);
                self.postMessage({id: data.id, results: []});
            }
        } catch (error) {
            self.postMessage({id: data.id, error: (error as Error).message || String(error)});
        }
    });
};
