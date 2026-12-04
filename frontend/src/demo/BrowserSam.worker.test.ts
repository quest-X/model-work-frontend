import {predictWithBrowserSam} from './BrowserSam';
import './BrowserSam.worker';

jest.mock('./BrowserSam', () => ({predictWithBrowserSam: jest.fn()}));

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
