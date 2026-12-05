import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Language} from '../../../data/LanguageConfig';
import {ResultImagePreview} from './InferenceResultsView';

it('opens the inference crop in a modal and closes it with the button or Escape', async () => {
    const onClose = jest.fn();
    const props: React.ComponentProps<typeof ResultImagePreview> = {
        result: {class_name: 'person', bbox: {x1: 0, y1: 0, x2: 10, y2: 10}} as never,
        image: {id: 'current'} as never,
        language: Language.CHINESE,
        onClose,
    };
    const view = render(<ResultImagePreview {...props}/>);
    expect(screen.getByRole('dialog', {name: '图片预览'})).toHaveAttribute('aria-modal', 'true');
    expect(document.querySelector('.BrowserTaskResultPane')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('图片加载失败'));
    fireEvent.click(screen.getByRole('button', {name: '关闭图片预览'}));
    expect(onClose).toHaveBeenCalledTimes(1);
    view.rerender(<ResultImagePreview {...props}/>);
    fireEvent.click(document.querySelector('.InferenceImagePreviewBackdrop') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(document, {key: 'Escape'});
    expect(onClose).toHaveBeenCalledTimes(3);
});

it('encodes masked previews as PNG without filling the clipped-out area', async () => {
    const originalImage = global.Image;
    const originalCreateUrl = URL.createObjectURL;
    const originalRevokeUrl = URL.revokeObjectURL;
    const context = {
        fillRect: jest.fn(), save: jest.fn(), beginPath: jest.fn(), moveTo: jest.fn(),
        lineTo: jest.fn(), closePath: jest.fn(), clip: jest.fn(), drawImage: jest.fn(), restore: jest.fn(),
    };
    const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const encode = jest.spyOn(HTMLCanvasElement.prototype, 'toBlob')
        .mockImplementation((callback, type) => callback(new Blob([], {type})));
    global.Image = class {
        onload: () => void;
        set src(_value: string) { queueMicrotask(() => this.onload()); }
    } as unknown as typeof Image;
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();

    try {
        const view = render(<ResultImagePreview
            result={{class_name: 'dog', bbox: {x1: 0, y1: 0, x2: 10, y2: 10},
                mask: {area: 50, mask_data: [[0, 0], [10, 0], [0, 10]]}} as never}
            image={{id: 'current', fileData: new File(['image'], 'frame.jpg', {type: 'image/jpeg'})} as never}
            language={Language.CHINESE}
            onClose={jest.fn()}
        />);
        await screen.findByRole('img', {name: 'dog'});
        expect(context.clip).toHaveBeenCalledTimes(1);
        expect(context.fillRect).not.toHaveBeenCalled();
        expect(encode.mock.calls[0][1]).toBe('image/png');
        view.unmount();
    } finally {
        global.Image = originalImage;
        URL.createObjectURL = originalCreateUrl;
        URL.revokeObjectURL = originalRevokeUrl;
        getContext.mockRestore();
        encode.mockRestore();
    }
});
