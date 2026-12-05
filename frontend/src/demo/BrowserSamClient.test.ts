import {predictWithBrowserSam, prepareBrowserSam} from './BrowserSamClient';

it('resets a stalled SAM worker and allows retry after timing out queued requests', async () => {
    jest.useFakeTimers();
    const originalWorker = global.Worker;
    const workers: FakeWorker[] = [];
    class FakeWorker {
        onmessage: (event: MessageEvent) => void;
        postMessage = jest.fn();
        terminate = jest.fn();
        constructor() {workers.push(this);}
    }
    global.Worker = FakeWorker as unknown as typeof Worker;
    try {
        const blob = new Blob();
        const prompt = {points: [[1, 2]] as [number, number][]};
        const preparation = prepareBrowserSam(blob).catch(error => error);
        const first = predictWithBrowserSam(blob, prompt).catch(error => error);
        const [request] = workers[0].postMessage.mock.calls[0];
        jest.advanceTimersByTime(119_000);
        workers[0].onmessage(new MessageEvent('message', {data: {id: request.id, stage: 'encode'}}));
        jest.advanceTimersByTime(119_000);
        expect(workers[0].terminate).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1_000);
        expect((await preparation).message).toMatch(/响应超时/);
        expect((await first).message).toMatch(/响应超时/);
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);

        const retry = predictWithBrowserSam(blob, prompt);
        const [next] = workers[1].postMessage.mock.calls[0];
        workers[1].onmessage(new MessageEvent('message', {data: {id: next.id, results: []}}));
        await expect(retry).resolves.toEqual([]);
        jest.advanceTimersByTime(120_000);
        expect(workers[1].terminate).not.toHaveBeenCalled();
    } finally {
        global.Worker = originalWorker;
        jest.useRealTimers();
    }
});
