import {predictWithBrowserSam, prepareBrowserSam} from './BrowserSam';
import './BrowserSam.worker';

jest.mock('./BrowserSam', () => ({predictWithBrowserSam: jest.fn(), prepareBrowserSam: jest.fn()}));

it('runs browser SAM requests one at a time', async () => {
    const postMessage = jest.spyOn(self, 'postMessage').mockImplementation(() => undefined);
    let finishFirst!: (results: []) => void;
    jest.mocked(predictWithBrowserSam)
        .mockImplementationOnce(() => new Promise(resolve => {finishFirst = resolve;}))
        .mockResolvedValueOnce([]);

    const send = (id: number) => self.onmessage?.(new MessageEvent('message', {
        data: {id, blob: new Blob(), prompt: {points: [[1, 2]]}},
    }));
    send(1);
    send(2);
    await Promise.resolve();
    expect(predictWithBrowserSam).toHaveBeenCalledTimes(1);

    finishFirst([]);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(predictWithBrowserSam).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledWith({id: 1, results: []});
    expect(postMessage).toHaveBeenCalledWith({id: 2, results: []});
    postMessage.mockRestore();
});

it.each([false, true])('runs a foreground request after background preparation (fails=%s)', async (fails) => {
    jest.clearAllMocks();
    const postMessage = jest.spyOn(self, 'postMessage').mockImplementation(() => undefined);
    let finishPreparation!: () => void;
    jest.mocked(prepareBrowserSam).mockImplementationOnce(() => new Promise((resolve, reject) => {
        finishPreparation = () => fails ? reject(new Error('background error')) : resolve();
    }));
    jest.mocked(predictWithBrowserSam).mockResolvedValueOnce([]);
    const blob = new Blob();
    const prompt = {points: [[1, 2]]};
    self.onmessage?.(new MessageEvent('message', {data: {id: 1, blob, preferWebGpu: true}}));
    self.onmessage?.(new MessageEvent('message', {data: {id: 2, blob, prompt, preferWebGpu: true}}));
    await Promise.resolve();
    expect(prepareBrowserSam).toHaveBeenCalledWith(blob, expect.any(Function), true);
    expect(predictWithBrowserSam).not.toHaveBeenCalled();

    finishPreparation();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(predictWithBrowserSam).toHaveBeenCalledWith(blob, prompt, expect.any(Function), true);
    expect(postMessage).toHaveBeenCalledWith(fails ? {id: 1, error: 'background error'} : {id: 1, results: []});
    expect(postMessage).toHaveBeenCalledWith({id: 2, results: []});
    postMessage.mockRestore();
});
