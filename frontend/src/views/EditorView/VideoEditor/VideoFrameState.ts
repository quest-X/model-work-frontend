import {ImageData} from '../../../store/labels/types';
import {ImageDataUtil} from '../../../utils/ImageDataUtil';

export function createVideoFramePlaceholders(frames: number): ImageData[] {
    const images: ImageData[] = [];
    for (let i = 0; i < frames; i++) {
        const image = ImageDataUtil.createImageDataFromFileData(new File([], `frame_${String(i).padStart(6, '0')}.jpg`, {type: 'image/jpeg'}));
        image.loadStatus = false;
        image.isSelected = true;
        images.push(image);
    }
    return images;
}

export function getPlaybackFrame(images: ImageData[], latestImages: ImageData[] | null, frame: number): ImageData | null {
    let image = images[frame];
    if (image?.isDeletedFrame) return null;
    if (image && image.labelRects.length === 0 && latestImages) {
        const latest = latestImages[frame];
        if (latest?.id === image.id && latest.labelRects.length > 0) image = latest;
    }
    return image || null;
}

export function findPlayableFrame(images: ImageData[], start: number, direction: 1 | -1): number {
    let frame = start;
    while (images[frame]?.isDeletedFrame) frame += direction;
    return frame >= 0 && frame < images.length ? frame : -1;
}
