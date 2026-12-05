import React from 'react';
import './Editor.scss';
import {ISize} from '../../../interfaces/ISize';
import {ImageData, LabelName, LabelPoint, LabelRect} from '../../../store/labels/types';
import {FileUtil} from '../../../utils/FileUtil';
import {AppState} from '../../../store';
import {connect} from 'react-redux';
import {updateActiveLabelId, updateImageDataById} from '../../../store/labels/actionCreators';
import {ImageRepository} from '../../../logic/imageRepository/ImageRepository';
import {LabelType} from '../../../data/enums/LabelType';
import {PopupWindowType} from '../../../data/enums/PopupWindowType';
import {CanvasUtil} from '../../../utils/CanvasUtil';
import {CustomCursorStyle} from '../../../data/enums/CustomCursorStyle';
import {ImageLoadManager} from '../../../logic/imageRepository/ImageLoadManager';
import {EventType} from '../../../data/enums/EventType';
import {EditorData} from '../../../data/EditorData';
import {EditorModel} from '../../../staticModels/EditorModel';
import {EditorActions} from '../../../logic/actions/EditorActions';
import {EditorUtil} from '../../../utils/EditorUtil';
import {ContextManager} from '../../../logic/hotkey/ContextManager';
import {ContextType} from '../../../data/enums/ContextType';
import Scrollbars from 'react-custom-scrollbars-2';
import {ViewPortActions} from '../../../logic/actions/ViewPortActions';
import LabelControlPanel from '../LabelControlPanel/LabelControlPanel';
import {IPoint} from '../../../interfaces/IPoint';
import {RenderEngineUtil} from '../../../utils/RenderEngineUtil';
import {LabelStatus} from '../../../data/enums/LabelStatus';
import {isEqual} from 'lodash';
import {AIActions} from '../../../logic/actions/AIActions';
import {VideoSelector} from '../../../store/selectors/VideoSelector';
import {ImageActions} from '../../../logic/actions/ImageActions';
import {RectLabelSelectOverlay} from './RectLabelSelectOverlay';
import {PosePointLabelSelectOverlay} from './PosePointLabelSelectOverlay';
import {PolygonLabelSelectOverlay} from './PolygonLabelSelectOverlay';
import {Language} from '../../../data/LanguageConfig';
import {AllLabelsRenderEngine} from '../../../logic/render/AllLabelsRenderEngine';
import {GeneralSelector} from '../../../store/selectors/GeneralSelector';
import {updatePreventCustomCursorStatus} from '../../../store/general/actionCreators';
import {AIState} from '../../../store/ai/types';
import {BROWSER_DIGIT_MODEL} from '../../../demo/DemoInferenceCatalog';

interface IProps {
    size: ISize;
    imageData: ImageData;
    activeLabelType: LabelType;
    updateImageDataById: typeof updateImageDataById;
    activePopupType: PopupWindowType;
    activeLabelId: string;
    customCursorStyle: CustomCursorStyle;
    imageDragMode: boolean;
    zoom: number;
    labelNames?: LabelName[];
    language?: Language;
    activeLabelViewType?: LabelType;
    imageAIStates?: AIState['imageAIStates'];
    enablePerClassColoration?: boolean;
    updateActiveLabelId?: typeof updateActiveLabelId;
    updatePreventCustomCursorStatus?: typeof updatePreventCustomCursorStatus;
}

interface IState {
    viewPortSize: ISize;
    isMiddleMouseDragging: boolean;
    lastMiddleMousePosition: IPoint | null;
}

export class Editor extends React.Component<IProps, IState> {
    private requestGeneration: number = 0;
    private mounted: boolean = false;

    constructor(props: IProps) {
        super(props);
        this.state = {
            viewPortSize: {
                width: 0,
                height: 0
            },
            isMiddleMouseDragging: false,
            lastMiddleMousePosition: null,
        };
    }

    // =================================================================================================================
    // LIFE CYCLE
    // =================================================================================================================

    public componentDidMount(): void {
        this.mounted = true;
        this.mountEventListeners();

        const {imageData, activeLabelType} = this.props;

        ContextManager.switchCtx(ContextType.EDITOR);
        // 初始化时使用当前的绘制工具类型
        EditorActions.mountRenderEnginesAndHelpers(activeLabelType);
        ImageLoadManager.addAndRun(this.loadImage(imageData));
        ViewPortActions.resizeCanvas(this.props.size);

        // 视频帧初次挂载时先隐藏未定位的光标；暂停后鼠标移动会显示十字点。
        if (VideoSelector.isVideoMode()) {
            if (EditorModel.cursor) EditorModel.cursor.style.display = 'none';
            if (EditorModel.mousePositionIndicator) EditorModel.mousePositionIndicator.style.display = 'none';
        }
    }

    public componentWillUnmount(): void {
        this.mounted = false;
        this.requestGeneration++;
        EditorActions.setLoadingStatus(false);
        this.unmountEventListeners();
    }

    public componentDidUpdate(prevProps: Readonly<IProps>): void {
        const {imageData, activeLabelType} = this.props;
        const previousImage = prevProps.imageData;
        // Restoring a snapshot resets the image cache even when the ID is unchanged.
        const sourceNeedsLoading = !imageData.loadStatus &&
            (previousImage.loadStatus || previousImage.fileData !== imageData.fileData);
        const imageChanged = previousImage.id !== imageData.id || sourceNeedsLoading;

        if (imageChanged) {
            // 视频播放中：画布已由 VideoEditor.handleVideoTimeUpdate 中的
            // EditorActions.fullRender() 直接重绘，无需再次渲染。
            // 跳过 loadImage 和 updateModelAndRender 以避免冗余开销。
            if (VideoSelector.isVideoPlaying() && EditorModel.videoFrameImage) {
                return;
            }
            EditorActions.setLoadingStatus(false);
            ImageLoadManager.addAndRun(this.loadImage(imageData));
        }

        if (prevProps.activeLabelType !== activeLabelType) {
            // 绘制工具改变时，始终切换渲染引擎到对应的工具类型
            EditorActions.swapSupportRenderingEngine(activeLabelType);
            ImageRepository.getById(imageData.id); // Retain the active-image LRU touch.
            AIActions.detect(imageData.id);
        }

        // loadImage renders only after it has a valid full-resolution image.
        // Rendering here during a cache miss clears the base layer while label
        // engines still draw the new image's raw coordinates.
        if (!imageChanged) this.updateModelAndRender();
    }

    // =================================================================================================================
    // EVENT HANDLERS
    // =================================================================================================================

    private mountedCanvas: HTMLCanvasElement | null = null;

    private mountEventListeners() {
        // 先清理可能残留的旧 listener（防止 React 18 StrictMode 双重 mount 泄漏）
        this.unmountEventListeners();

        this.mountedCanvas = EditorModel.canvas;
        window.addEventListener(EventType.MOUSE_MOVE, this.update);
        window.addEventListener(EventType.MOUSE_UP, this.update);
        this.mountedCanvas.addEventListener(EventType.MOUSE_DOWN, this.update);
        this.mountedCanvas.addEventListener(EventType.MOUSE_WHEEL, this.handleWheelEvent);

        // 中键拖拽事件监听器
        this.mountedCanvas.addEventListener(EventType.MOUSE_DOWN, this.handleMiddleMouseDown);
        window.addEventListener(EventType.MOUSE_MOVE, this.handleMiddleMouseMove);
        window.addEventListener(EventType.MOUSE_UP, this.handleMiddleMouseUp);
    }

    private unmountEventListeners() {
        window.removeEventListener(EventType.MOUSE_MOVE, this.update);
        window.removeEventListener(EventType.MOUSE_UP, this.update);
        window.removeEventListener(EventType.MOUSE_MOVE, this.handleMiddleMouseMove);
        window.removeEventListener(EventType.MOUSE_UP, this.handleMiddleMouseUp);

        const cvs = this.mountedCanvas || EditorModel.canvas;
        if (cvs) {
            cvs.removeEventListener(EventType.MOUSE_DOWN, this.update);
            cvs.removeEventListener(EventType.MOUSE_WHEEL, this.handleWheelEvent);
            cvs.removeEventListener(EventType.MOUSE_DOWN, this.handleMiddleMouseDown);
        }
        this.mountedCanvas = null;
    }

    // =================================================================================================================
    // LOAD IMAGE
    // =================================================================================================================

    private loadImage = async (imageData: ImageData): Promise<void> => {
        const generation = ++this.requestGeneration;
        if (imageData.loadStatus) {
            // 视频模式：复用缓存的 videoFrameImage（尺寸与视频一致），同步设置，零延迟
            if (VideoSelector.isVideoMode()) {
                if (EditorModel.videoFrameImage) {
                    EditorActions.setActiveImage(EditorModel.videoFrameImage);
                    this.updateModelAndRender();
                }
                // Sidebar repository entries are downscaled thumbnails. Using
                // one as the editor image corrupts the full-resolution label
                // coordinate system; FramePlayer will publish the real frame.
                return;
            }
            const cachedImage = ImageRepository.getById(imageData.id);
            if (cachedImage) {
                EditorActions.setActiveImage(cachedImage);
                AIActions.detect(imageData.id);
                this.updateModelAndRender();
            } else {
                this.loadMissingImage(imageData, generation);
            }
            return;
        }
        this.loadMissingImage(imageData, generation);
    };

    private loadMissingImage = (imageData: ImageData, generation: number) => {
        // On-demand video placeholders are rendered by FramePlayer after its
        // backend fetch. They cannot be decoded with FileUtil.
        if (!imageData.fileData || imageData.fileData.size === 0) return;
        EditorActions.setLoadingStatus(true);
        FileUtil.loadImage(imageData.fileData)
            .then((image: HTMLImageElement) => this.saveLoadedImage(image, imageData, generation))
            .catch(error => this.handleLoadImageError(imageData, generation, error));
    };

    private isCurrentRequest = (imageId: string, generation: number): boolean =>
        this.mounted && generation === this.requestGeneration && imageId === this.props.imageData.id;

    private discardLoadedImage = (image: HTMLImageElement) => {
        const source = image.getAttribute('src');
        if (source?.startsWith('blob:')) URL.revokeObjectURL(source);
        image.src = '';
    };

    private saveLoadedImage = (image: HTMLImageElement, imageData: ImageData, generation: number) => {
        if (!this.isCurrentRequest(imageData.id, generation)) {
            this.discardLoadedImage(image);
            return;
        }
        const updatedImageData = {...this.props.imageData, loadStatus: true};
        this.props.updateImageDataById(imageData.id, updatedImageData);
        ImageRepository.storeImage(imageData.id, image);
        EditorActions.setActiveImage(image);
        AIActions.detect(imageData.id);
        EditorActions.setLoadingStatus(false);
        this.updateModelAndRender();
    };

    private handleLoadImageError = (imageData: ImageData, generation: number, error?: unknown) => {
        if (!this.isCurrentRequest(imageData.id, generation)) return;
        EditorActions.setLoadingStatus(false);
        console.error(`[Editor] 图像加载失败: ${imageData.fileData?.name} (size=${imageData.fileData?.size})`, error);
    };

    // =================================================================================================================
    // HELPER METHODS
    // =================================================================================================================

    private updateModelAndRender = () => {
        ViewPortActions.updateViewPortSize();
        ViewPortActions.updateDefaultViewPortImageRect();
        ViewPortActions.resizeViewPortContent();
        EditorActions.fullRender();
    };

    private update = (event: MouseEvent) => {
        // 播放时不处理标注；暂停后继续显示十字点并允许编辑当前帧。
        if (VideoSelector.isVideoMode() && VideoSelector.isVideoPlaying()) {
            if (EditorModel.cursor) {
                EditorModel.cursor.style.display = 'none';
            }
            if (EditorModel.mousePositionIndicator) {
                EditorModel.mousePositionIndicator.style.display = 'none';
            }
            return;
        }

        EditorModel.mousePositionOnViewPortContent = CanvasUtil.getMousePositionOnCanvasFromEvent(
            event,
            EditorModel.canvas
        );
        const editorData: EditorData = EditorActions.getEditorData(event);
        EditorModel.primaryRenderingEngine.update(editorData);

        EditorModel.supportRenderingEngine && EditorModel.supportRenderingEngine.update(editorData);

        EditorActions.fullRender();
        if (EditorModel.cursor && EditorModel.mousePositionIndicator) {
            !this.props.activePopupType && EditorActions.updateMousePositionIndicator(event);
        }
    };

    private handleWheelEvent = (event: WheelEvent) => {
        event.preventDefault();

        if (event.shiftKey) {
            // Shift+滚轮 — 水平平移画布（部分浏览器会把 shift+滚轮 的位移量转写进 deltaX 而非 deltaY，两者都要兼容）
            const horizontalDelta = event.deltaX !== 0 ? event.deltaX : event.deltaY;
            if (EditorModel.viewPortScrollbars) {
                const currentScrollLeft = EditorModel.viewPortScrollbars.getScrollLeft();
                EditorModel.viewPortScrollbars.scrollLeft(currentScrollLeft + horizontalDelta);
            }
        } else if (event.ctrlKey || event.metaKey) {
            // 触控板捏合缩放 (pinch) — 浏览器将 pinch 转换为 ctrlKey + wheel
            const zoomDelta = -event.deltaY * 0.01;
            ViewPortActions.zoomByDelta(zoomDelta);
            EditorModel.mousePositionOnViewPortContent = CanvasUtil.getMousePositionOnCanvasFromEvent(
                event,
                EditorModel.canvas
            );
        } else if (event.altKey) {
            // Alt+滚轮 — 竖直平移画布
            if (EditorModel.viewPortScrollbars) {
                const currentScrollTop = EditorModel.viewPortScrollbars.getScrollTop();
                EditorModel.viewPortScrollbars.scrollTop(currentScrollTop + event.deltaY);
            }
        } else {
            // 视频帧由时间轴和方向键控制；滚轮的连续事件不应反复触发视频 seek。
            if (VideoSelector.isVideoMode()) return;
            // 静态图片：无修饰键滚轮切换上一张/下一张图。
            if (event.deltaY > 0) {
                ImageActions.goToNextImage();
            } else if (event.deltaY < 0) {
                ImageActions.goToPreviousImage();
            }
        }
    };

    private handleMiddleMouseDown = (event: MouseEvent) => {
        // 只处理中键（button = 1）
        if (event.button === 1) {
            event.preventDefault();
            if (event.detail === 2) {
                this.setState({isMiddleMouseDragging: false, lastMiddleMousePosition: null});
                ViewPortActions.setDefaultZoom();
                return;
            }
            this.setState({
                isMiddleMouseDragging: true,
                lastMiddleMousePosition: {x: event.clientX, y: event.clientY}
            });
            // Show grab cursor via DOM (bypass Redux to avoid circular import)
            if (EditorModel.cursor) {
                EditorModel.cursor.className = 'Cursor grabbing';
                const img = EditorModel.cursor.querySelector('img');
                if (img) img.src = 'ico/hand-fill-grab.png';
            }
        }
    };

    private handleMiddleMouseMove = (event: MouseEvent) => {
        if (this.state.isMiddleMouseDragging && this.state.lastMiddleMousePosition) {
            event.preventDefault();

            // 计算鼠标移动的距离
            const deltaX = event.clientX - this.state.lastMiddleMousePosition.x;
            const deltaY = event.clientY - this.state.lastMiddleMousePosition.y;

            // 获取当前滚动位置并应用偏移
            if (EditorModel.viewPortScrollbars) {
                const currentScrollLeft = EditorModel.viewPortScrollbars.getScrollLeft();
                const currentScrollTop = EditorModel.viewPortScrollbars.getScrollTop();

                EditorModel.viewPortScrollbars.scrollLeft(currentScrollLeft - deltaX);
                EditorModel.viewPortScrollbars.scrollTop(currentScrollTop - deltaY);
            }

            // 更新最后的鼠标位置
            this.setState({
                lastMiddleMousePosition: {x: event.clientX, y: event.clientY}
            });
        }
    };

    private handleMiddleMouseUp = (event: MouseEvent) => {
        if (event.button === 1 && this.state.isMiddleMouseDragging) {
            event.preventDefault();
            this.setState({
                isMiddleMouseDragging: false,
                lastMiddleMousePosition: null
            });
            // Restore default cursor
            if (EditorModel.cursor) {
                EditorModel.cursor.className = 'Cursor';
                const img = EditorModel.cursor.querySelector('img');
                if (img) img.src = '';
            }
        }
    };

    private getOptionsPanels = () => {
        const editorData: EditorData = EditorActions.getEditorData();
        if (this.props.activeLabelType === LabelType.RECT || this.props.activeLabelType === LabelType.ALL) {
            return this.props.imageData.labelRects
                .filter((labelRect: LabelRect) => labelRect.isCreatedByAI && labelRect.status !== LabelStatus.ACCEPTED)
                .map((labelRect: LabelRect) => {
                    const positionOnImage: IPoint = {
                        x: labelRect.rect.x,
                        y: labelRect.rect.y
                    };
                    const positionOnViewPort: IPoint = RenderEngineUtil.transferPointFromImageToViewPortContent(
                        positionOnImage,
                        editorData
                    );
                    return (
                        <LabelControlPanel
                            position={positionOnViewPort}
                            labelData={labelRect}
                            imageData={this.props.imageData}
                            key={labelRect.id}
                        />
                    );
                });
        } else if (this.props.activeLabelType === LabelType.POINT) {
            return this.props.imageData.labelPoints
                .filter(
                    (labelPoint: LabelPoint) => labelPoint.isCreatedByAI && labelPoint.status !== LabelStatus.ACCEPTED
                )
                .map((labelPoint: LabelPoint) => {
                    const positionOnImage: IPoint = {
                        x: labelPoint.point.x,
                        y: labelPoint.point.y
                    };
                    const positionOnViewPort: IPoint = RenderEngineUtil.transferPointFromImageToViewPortContent(
                        positionOnImage,
                        editorData
                    );
                    return (
                        <LabelControlPanel
                            position={positionOnViewPort}
                            labelData={labelPoint}
                            imageData={this.props.imageData}
                            key={labelPoint.id}
                        />
                    );
                });
        } else return null;
    };

    private onRectLabelChange = (rectId: string, labelId: string) => {
        if (labelId) {
            const selectedLabel = this.props.labelNames?.find(labelName => labelName.id === labelId);
            if (!selectedLabel) return;
        }

        const newImageData: ImageData = {
            ...this.props.imageData,
            // labelId 为空表示选择 none：清除已指定标签和 AI 建议标签。
            labelRects: this.props.imageData.labelRects.map(labelRect =>
                labelRect.id === rectId
                    ? {...labelRect, labelId: labelId || null, suggestedLabel: null,
                        confidence: labelRect.annotationModel === BROWSER_DIGIT_MODEL && labelRect.labelId !== (labelId || null)
                            ? undefined : labelRect.confidence}
                    : labelRect
            )
        };
        this.props.updateImageDataById(this.props.imageData.id, newImageData);
        if (EditorModel.playbackImageData?.id === newImageData.id) {
            EditorModel.playbackImageData = newImageData;
        }
        EditorActions.fullRender();
        this.props.updateActiveLabelId?.(rectId);
    };

    private onPosePointLabelChange = (pointId: string, labelId: string) => {
        const imageData = this.props.imageData;
        if (!this.props.labelNames?.some(label => label.id === labelId)) return;
        const updated: ImageData = {
            ...imageData,
            labelPoints: imageData.labelPoints.map(point => point.id === pointId
                ? {...point, labelId, suggestedLabel: null}
                : point),
        };
        this.props.updateImageDataById(imageData.id, updated);
        if (EditorModel.playbackImageData?.id === imageData.id) {
            EditorModel.playbackImageData = updated;
        }
        EditorActions.fullRender();
        this.props.updateActiveLabelId?.(pointId);
    };

    private onPolygonLabelChange = (polygonId: string, labelId: string) => {
        if (labelId && !this.props.labelNames?.some(label => label.id === labelId)) return;
        const imageData = this.props.imageData;
        const updated = {
            ...imageData,
            labelPolygons: imageData.labelPolygons.map(polygon => polygon.id === polygonId
                ? {...polygon, labelId: labelId || null, suggestedLabel: null}
                : polygon),
        };
        this.props.updateImageDataById(imageData.id, updated);
        if (EditorModel.playbackImageData?.id === imageData.id) EditorModel.playbackImageData = updated;
        this.props.updateActiveLabelId?.(polygonId);
    };

    private getPolygonLabelSelectOverlay = () => {
        const viewType = this.props.activeLabelViewType ?? this.props.activeLabelType;
        const visible = (GeneralSelector.getSmartAnnotationActiveStatus() ||
            viewType === LabelType.ALL || viewType === LabelType.POLYGON) &&
            (this.props.imageAIStates?.get(this.props.imageData.id)?.segmentationLabelsVisible ?? true) &&
            !GeneralSelector.getEraserMode() && !GeneralSelector.getTrackingMode() &&
            !this.props.imageDragMode;
        return <PolygonLabelSelectOverlay
            editorData={EditorActions.getEditorData()}
            labelPolygons={this.props.imageData.labelPolygons || []}
            labelNames={this.props.labelNames || []}
            language={this.props.language}
            visible={visible}
            onChange={this.onPolygonLabelChange}
            onActivate={polygonId => this.props.updateActiveLabelId?.(polygonId)}
            onInteractionChange={active => this.props.updatePreventCustomCursorStatus?.(active)}
        />;
    };

    private getPosePointLabelSelectOverlay = () => {
        const viewType = this.props.activeLabelViewType ?? this.props.activeLabelType;
        const visible = (GeneralSelector.getSmartAnnotationActiveStatus() ||
            viewType === LabelType.ALL || viewType === LabelType.POINT) &&
            (this.props.imageAIStates?.get(this.props.imageData.id)?.aiLabelsVisible ?? true) &&
            !GeneralSelector.getEraserMode() &&
            !GeneralSelector.getTrackingMode() &&
            !this.props.imageDragMode;
        return <PosePointLabelSelectOverlay
            editorData={EditorActions.getEditorData()}
            labelPoints={this.props.imageData.labelPoints || []}
            labelNames={this.props.labelNames || []}
            visible={visible}
            onChange={this.onPosePointLabelChange}
            onActivate={pointId => this.props.updateActiveLabelId?.(pointId)}
            onInteractionChange={active => this.props.updatePreventCustomCursorStatus?.(active)}
            onDragStart={(pointId, clientX, clientY) => {
                const engine = EditorModel.supportRenderingEngine;
                if (engine instanceof AllLabelsRenderEngine) {
                    engine.startPosePointDragFromLabel(pointId, clientX, clientY);
                }
            }}
        />;
    };

    private getRectLabelSelectOverlay = () => {
        const activeLabelViewType = this.props.activeLabelViewType ?? this.props.activeLabelType;
        const aiState = this.props.imageAIStates?.get(this.props.imageData.id);
        const visible =
            (GeneralSelector.getSmartAnnotationActiveStatus() ||
                activeLabelViewType === LabelType.RECT || activeLabelViewType === LabelType.ALL) &&
            (aiState?.aiLabelsVisible ?? true) &&
            !GeneralSelector.getEraserMode() && !GeneralSelector.getTrackingMode() &&
            !this.props.imageDragMode;

        // Keep both visual variants in RectLabelSelectOverlay. style 2 is primary;
        // change only this prop to 'style-1' when the transparent variant is requested.
        return (
            <RectLabelSelectOverlay
                editorData={EditorActions.getEditorData()}
                labelRects={this.props.imageData.labelRects || []}
                labelNames={this.props.labelNames || []}
                language={this.props.language}
                enablePerClassColoration={this.props.enablePerClassColoration}
                styleVariant='style-2'
                visible={visible}
                onChange={this.onRectLabelChange}
                onActivate={labelId => this.props.updateActiveLabelId?.(labelId)}
                onInteractionChange={active => this.props.updatePreventCustomCursorStatus?.(active)}
            />
        );
    };

    private onScrollbarsUpdate = scrollbarContent => {
        const newViewPortContentSize = {
            width: scrollbarContent.scrollWidth,
            height: scrollbarContent.scrollHeight
        };
        if (!isEqual(newViewPortContentSize, this.state.viewPortSize)) {
            this.setState({viewPortSize: newViewPortContentSize});
        }
    };

    public render() {
        return (
            <div className='Editor' ref={ref => (EditorModel.editor = ref)} draggable={false}>
                <div className='CanvasViewPane primary'>
                        <Scrollbars
                            ref={ref => (EditorModel.viewPortScrollbars = ref)}
                            renderTrackHorizontal={props => <div {...props} className='track-horizontal' />}
                            renderTrackVertical={props => <div {...props} className='track-vertical' />}
                            onUpdate={this.onScrollbarsUpdate}
                        >
                            <div className='ViewPortContent'>
                                <canvas
                                    className='ImageCanvas'
                                    ref={ref => (EditorModel.canvas = ref)}
                                    draggable={false}
                                    onContextMenu={(event: React.MouseEvent<HTMLCanvasElement>) =>
                                        event.preventDefault()
                                    }
                                    onMouseDown={(event: React.MouseEvent<HTMLCanvasElement>) => {
                                        if (event.button === 1) event.preventDefault();
                                    }}
                                />
                                {this.getRectLabelSelectOverlay()}
                                {this.getPolygonLabelSelectOverlay()}
                                {this.getPosePointLabelSelectOverlay()}
                                {this.getOptionsPanels()}
                            </div>
                        </Scrollbars>
                    </div>
                <div
                    className='MousePositionIndicator'
                    ref={ref => (EditorModel.mousePositionIndicator = ref)}
                    draggable={false}
                />
                <div
                    className={EditorUtil.getCursorStyle(this.props.customCursorStyle)}
                    ref={ref => (EditorModel.cursor = ref)}
                    draggable={false}
                >
                    <img
                        draggable={false}
                        alt={'indicator'}
                        src={EditorUtil.getIndicator(this.props.customCursorStyle)}
                    />
                </div>
            </div>
        );
    }
}

const mapDispatchToProps = {
    updateImageDataById,
    updateActiveLabelId,
    updatePreventCustomCursorStatus
};

const mapStateToProps = (state: AppState) => ({
    activeLabelType: state.labels.activeLabelType,
    activePopupType: state.general.activePopupType,
    activeLabelId: state.labels.activeLabelId,
    customCursorStyle: state.general.customCursorStyle,
    imageDragMode: state.general.imageDragMode,
    zoom: state.general.zoom,
    labelNames: state.labels.labels,
    language: state.general.language,
    activeLabelViewType: state.labels.activeLabelViewType,
    imageAIStates: state.ai.imageAIStates,
    enablePerClassColoration: state.general.enablePerClassColoration
});

export default connect(mapStateToProps, mapDispatchToProps)(Editor);
