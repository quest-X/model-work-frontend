import {predictWithBrowserSam} from './BrowserSam';

let queue = Promise.resolve();

self.onmessage = ({data}: MessageEvent) => {
    queue = queue.then(async () => {
        try {
            const results = await predictWithBrowserSam(data.blob, data.prompt,
                stage => self.postMessage({id: data.id, stage}));
            self.postMessage({id: data.id, results});
        } catch (error) {
            self.postMessage({id: data.id, error: (error as Error).message || String(error)});
        }
    });
};
