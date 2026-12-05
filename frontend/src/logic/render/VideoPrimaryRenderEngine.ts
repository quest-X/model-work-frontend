import {IRect} from '../../interfaces/IRect';
import {PrimaryEditorRenderEngine} from './PrimaryEditorRenderEngine';
import {VideoSelector} from '../../store/selectors/VideoSelector';
import {EditorModel} from '../../staticModels/EditorModel';
import {ViewPortActions} from '../actions/ViewPortActions';

/**
 * Native video stays on the compositor; the canvas renders annotations and fallback frames.
 */
export class VideoPrimaryRenderEngine extends PrimaryEditorRenderEngine {
    private nativeGeometry = '';
    private nativeVideo: HTMLVideoElement | null = null;

    public constructor(canvas: HTMLCanvasElement) {
        super(canvas);
    }

    private positionNativeVideo(video: HTMLVideoElement, imageRect: IRect): boolean {
        const host = video.parentElement;
        if (!host) return false;
        const geometry = JSON.stringify([imageRect, EditorModel.viewPortSize, ViewPortActions.getAbsoluteScrollPosition()]);
        if (geometry !== this.nativeGeometry || video !== this.nativeVideo || video.style.position !== 'absolute') {
            const canvasBounds = this.canvas.getBoundingClientRect();
            const hostBounds = host.getBoundingClientRect();
            const bounds = {
                position: 'absolute',
                left: `${canvasBounds.left - hostBounds.left + imageRect.x}px`,
                top: `${canvasBounds.top - hostBounds.top + imageRect.y}px`,
                width: `${imageRect.width}px`,
                height: `${imageRect.height}px`,
                maxWidth: 'none', maxHeight: 'none',
            };
            Object.assign(video.style, bounds);
            const frameCanvas = host.querySelector<HTMLCanvasElement>('.VideoCanvas');
            if (frameCanvas) Object.assign(frameCanvas.style, bounds);
            this.nativeGeometry = geometry;
            this.nativeVideo = video;
        }
        return true;
    }

    public drawImage(image: HTMLImageElement, imageRect: IRect) {
        if (!imageRect) return;
        const video = EditorModel.videoElement;
        const capturedFrame = EditorModel.videoFrameCanvas;
        if (video && (video.readyState >= 2 || (video.seeking && this.nativeVideo === video))) {
            // A mounted playback canvas retains its preview while the decoder seeks.
            if (this.positionNativeVideo(video, imageRect)) return;
        }
        if (video && video.readyState >= 2) {
            this.canvas.getContext('2d')?.drawImage(video, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
            return;
        }
        if (video && capturedFrame) {
            this.canvas.getContext('2d')?.drawImage(capturedFrame, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
            return;
        }
        const src = VideoSelector.isVideoPlaying()
            ? (EditorModel.videoFrameImage || image)
            : image;
        super.drawImage(src, imageRect);
    }
}



























