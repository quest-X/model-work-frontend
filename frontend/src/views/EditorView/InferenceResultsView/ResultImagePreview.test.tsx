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
