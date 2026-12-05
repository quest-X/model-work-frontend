declare const OffscreenCanvas: new (width: number, height: number) => {
    getContext(type: '2d'): Pick<CanvasRenderingContext2D, 'drawImage'> | null;
    convertToBlob(options: {type: string; quality: number}): Promise<Blob>;
};

export interface PreparedBrowserImage {
    blob: Blob;
    scaleX: number;
    scaleY: number;
    sourceWidth: number;
    sourceHeight: number;
}

export async function encodeBrowserDepthFrame(bitmap: ImageBitmap): Promise<Blob> {
    try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Video capture canvas unavailable');
        context.drawImage(bitmap, 0, 0);
        return await canvas.convertToBlob({type: 'image/jpeg', quality: .9});
    } finally {
        bitmap.close();
    }
}

export async function prepareBrowserImage(blob: Blob): Promise<PreparedBrowserImage> {
    const image = await createImageBitmap(blob);
    const sourceWidth = image.width, sourceHeight = image.height;
    const scale = Math.min(1, 1280 / Math.max(sourceWidth, sourceHeight));
    if (scale === 1) {
        image.close();
        return {blob, scaleX: 1, scaleY: 1, sourceWidth, sourceHeight};
    }
    const width = Math.round(sourceWidth * scale), height = Math.round(sourceHeight * scale);
    const canvas = typeof document === 'undefined'
        ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    try {
        if ('toBlob' in canvas) {
            canvas.width = width;
            canvas.height = height;
        }
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Cannot resize image for browser inference');
        context.drawImage(image, 0, 0, width, height);
    } finally {
        image.close();
    }
    const resized = 'convertToBlob' in canvas
        ? await canvas.convertToBlob({type: 'image/jpeg', quality: .88})
        : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
    if (!resized) throw new Error('Cannot encode image for browser inference');
    return {blob: resized, scaleX: sourceWidth / width, scaleY: sourceHeight / height, sourceWidth, sourceHeight};
}
