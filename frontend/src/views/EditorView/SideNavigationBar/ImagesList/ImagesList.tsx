import React from 'react';
import classNames from 'classnames';
import {connect} from "react-redux";
import {LabelType} from "../../../../data/enums/LabelType";
import {ISize} from "../../../../interfaces/ISize";
import {AppState} from "../../../../store";
import {ImageData, LabelPoint, LabelRect} from "../../../../store/labels/types";
import {VirtualList} from "../../../Common/VirtualList/VirtualList";
import ImagePreview from "../ImagePreview/ImagePreview";
import './ImagesList.scss';
import {ContextManager} from "../../../../logic/hotkey/ContextManager";
import {ContextType} from "../../../../data/enums/ContextType";
import {ImageActions} from "../../../../logic/actions/ImageActions";
import {EventType} from "../../../../data/enums/EventType";
import {LabelStatus} from "../../../../data/enums/LabelStatus";
import {toggleImageSelection, selectImageRange, selectAllImages, updateImageData} from "../../../../store/labels/actionCreators";
import {store} from "../../../../index";
import {Settings} from '../../../../settings/Settings';
import {Language, LanguageConfig} from "../../../../data/LanguageConfig";

interface IProps {
    activeImageIndex: number;
    imagesData: ImageData[];
    activeLabelType: LabelType;
    imageAIStates: AppState['ai']['imageAIStates'];
    language: Language;
}

type SourceFilter = 'all' | 'manual' | 'model';
type StatusFilter = 'all' | 'unannotated' | 'annotated';
type TaskFilter = 'all' | 'detect' | 'segment' | 'pose' | 'depth' | 'ocr';

const TASKS: Array<{value: Exclude<TaskFilter, 'all'>; zh: string; en: string}> = [
    {value: 'detect', zh: '目标检测', en: 'Object detection'},
    {value: 'segment', zh: '目标分割', en: 'Segmentation'},
    {value: 'pose', zh: '姿态估计', en: 'Pose estimation'},
    {value: 'depth', zh: '深度估计', en: 'Depth estimation'},
    {value: 'ocr', zh: '文字识别', en: 'Text recognition'},
];

// eslint-disable-next-line complexity
export function matchesImageFilters(image: ImageData, source: SourceFilter, status: StatusFilter, task: TaskFilter): boolean {
    const rects = (image.labelRects || []).filter(rect => !rect.isPrompt);
    const polygons = image.labelPolygons || [];
    const points = image.labelPoints || [];
    const lines = image.labelLines || [];
    const allLabels = [...rects, ...polygons, ...points, ...lines];
    const hasImageTags = (image.labelNameIds || []).length > 0;
    const annotated = allLabels.length > 0 || hasImageTags;
    if (status === 'annotated' && !annotated) return false;
    if (status === 'unannotated' && annotated) return false;
    const fromSource = (label: {isCreatedByAI: boolean}) => source === 'all' ||
        (source === 'model' ? label.isCreatedByAI === true : label.isCreatedByAI !== true);
    if (task === 'detect') return rects.some(rect => rect.annotationSource !== 'PaddleOCR' && fromSource(rect));
    if (task === 'segment') return polygons.some(fromSource);
    if (task === 'ocr') return rects.some(rect => rect.annotationSource === 'PaddleOCR' && fromSource(rect));
    if (task === 'pose') return points.some(point => !!point.poseGroupId && fromSource(point));
    if (task === 'depth') return false;
    return (source !== 'model' && hasImageTags) || allLabels.some(fromSource) || (source === 'all' && !annotated);
}

interface IState {
    size: ISize;
    isCtrlPressed: boolean;
    isShiftPressed: boolean;
    lastClickedIndex: number | null;
    isDragActive: boolean;
    sourceFilter: SourceFilter;
    statusFilter: StatusFilter;
    taskFilter: TaskFilter;
}

export class ImagesList extends React.Component<IProps, IState> {
    private imagesListRef: HTMLDivElement;
    private selectionImages: ImageData[];
    private firstSelectedIndex = -1;
    private filteredImages: ImageData[];
    private filteredKey = '';
    private filteredIndices: number[] = [];
    private filteredRevision = 0;

    private getFilteredIndices = (): number[] => {
        const {sourceFilter, statusFilter, taskFilter} = this.state;
        const key = `${sourceFilter}/${statusFilter}/${taskFilter}`;
        if (this.filteredImages !== this.props.imagesData || this.filteredKey !== key) {
            this.filteredImages = this.props.imagesData;
            this.filteredKey = key;
            const indices: number[] = [];
            this.props.imagesData.forEach((image, index) => {
                if (matchesImageFilters(image, sourceFilter, statusFilter, taskFilter)) indices.push(index);
            });
            if (indices.length !== this.filteredIndices.length ||
                indices.some((index, position) => index !== this.filteredIndices[position])) {
                this.filteredRevision++;
            }
            this.filteredIndices = indices;
        }
        return this.filteredIndices;
    };

    constructor(props: IProps) {
        super(props);

        this.state = {
            size: null,
            isCtrlPressed: false,
            isShiftPressed: false,
            lastClickedIndex: null,
            isDragActive: false,
            sourceFilter: 'all',
            statusFilter: 'all',
            taskFilter: 'all',
        }
    }

    // 与 QueueList 复用同一条上传入口：派发 opensight:drop-files，
    // 由 EditorContainer.handleFileDrop 统一处理图片/视频/zip 标注包路由
    private dragCounter = 0;

    private handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        this.dragCounter++;
        this.setState({ isDragActive: true });
    };

    private handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
    };

    private handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        this.dragCounter--;
        if (this.dragCounter <= 0) {
            this.dragCounter = 0;
            this.setState({ isDragActive: false });
        }
    };

    private handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        this.dragCounter = 0;
        this.setState({ isDragActive: false });
        const files = Array.from(event.dataTransfer.files || []);
        if (files.length === 0) return;
        window.dispatchEvent(new CustomEvent('opensight:drop-files', { detail: files }));
    };

    public componentDidMount(): void {
        this.updateListSize();
        window.addEventListener(EventType.RESIZE, this.updateListSize);
        window.addEventListener(EventType.KEY_DOWN, this.handleKeyDown);
        window.addEventListener(EventType.KEY_UP, this.handleKeyUp);
    }

    public componentDidUpdate(prevProps: IProps): void {
        if (prevProps.imagesData !== this.props.imagesData && this.state.taskFilter !== 'all' &&
            !this.props.imagesData.some(image => matchesImageFilters(image, 'all', 'all', this.state.taskFilter))) {
            this.setState({taskFilter: 'all'});
        }
    }

    public componentWillUnmount(): void {
        window.removeEventListener(EventType.RESIZE, this.updateListSize);
        window.removeEventListener(EventType.KEY_DOWN, this.handleKeyDown);
        window.removeEventListener(EventType.KEY_UP, this.handleKeyUp);
    }

    private updateListSize = () => {
        if (!this.imagesListRef)
            return;

        const listBoundingBox = this.imagesListRef.getBoundingClientRect();
        this.setState({
            size: {
                width: listBoundingBox.width,
                height: listBoundingBox.height
            }
        })
    };

    private isImageChecked = (index:number): boolean => {
        const imageData = this.props.imagesData[index]
        switch (this.props.activeLabelType) {
            case LabelType.ALL:
                return imageData.labelLines.length > 0
                    || imageData.labelNameIds.length > 0
                    || imageData.labelPolygons.length > 0
                    || imageData.labelPoints.some(label => label.status === LabelStatus.ACCEPTED)
                    || imageData.labelRects.some(label => label.status === LabelStatus.ACCEPTED);
            case LabelType.LINE:
                return imageData.labelLines.length > 0
            case LabelType.IMAGE_RECOGNITION:
                return imageData.labelNameIds.length > 0
            case LabelType.POINT:
                return imageData.labelPoints
                    .filter((labelPoint: LabelPoint) => labelPoint.status === LabelStatus.ACCEPTED)
                    .length > 0
            case LabelType.POLYGON:
                return imageData.labelPolygons.length > 0
            case LabelType.RECT:
                return imageData.labelRects
                    .filter((labelRect: LabelRect) => labelRect.status === LabelStatus.ACCEPTED)
                    .length > 0
        }
    };

    private handleKeyDown = (event: KeyboardEvent) => {
        // 输入框中不拦截快捷键
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
            return;
        }

        if (event.ctrlKey || event.metaKey) { // Support both Ctrl and Cmd (for Mac)
            this.setState({ isCtrlPressed: true });

            // Handle Ctrl+A for select all (only when images exist)
            if ((event.key === 'a' || event.key === 'A') && this.props.imagesData.length > 0) {
                event.preventDefault(); // Prevent browser's default select all
                this.handleSelectAll();
                return;
            }
        }
        if (event.shiftKey) {
            this.setState({ isShiftPressed: true });
        }
    };

    private handleKeyUp = (event: KeyboardEvent) => {
        if (!event.ctrlKey && !event.metaKey) {
            this.setState({ isCtrlPressed: false });
        }
        if (!event.shiftKey) {
            this.setState({ isShiftPressed: false });
        }
    };

    private notifySelectionChanged = (startIndex: number, endIndex: number) => {
        window.dispatchEvent(new CustomEvent('opensight:image-selection-changed', {
            detail: { startIndex, endIndex }
        }));
    };

    private onClickHandler = (index: number) => {
        const imageData = this.props.imagesData[index];

        if (this.state.isShiftPressed && this.state.lastClickedIndex !== null) {
            const indices = this.getFilteredIndices();
            if (indices.length === this.props.imagesData.length) {
                store.dispatch(selectImageRange(this.state.lastClickedIndex, index));
                this.notifySelectionChanged(this.state.lastClickedIndex, index);
            } else {
                const start = Math.min(this.state.lastClickedIndex, index);
                const end = Math.max(this.state.lastClickedIndex, index);
                const selected = new Set(indices.filter(item => item >= start && item <= end));
                store.dispatch(updateImageData(this.props.imagesData.map((image, item) =>
                    ({...image, isSelected: selected.has(item)}))));
                this.notifySelectionChanged(-1, -1);
            }
        } else if (this.state.isCtrlPressed) {
            store.dispatch(toggleImageSelection(imageData.id));
            this.setState({ lastClickedIndex: index });
            this.notifySelectionChanged(-1, -1);
        } else {
            ImageActions.goToImageByIndex(index);
            store.dispatch(selectImageRange(index, index));
            this.setState({ lastClickedIndex: index });
            this.notifySelectionChanged(-1, -1);
        }
    };

    private handleSelectAll = () => {
        const visible = this.getFilteredIndices();
        if (visible.length !== this.props.imagesData.length) {
            const selected = new Set(visible);
            const allVisibleSelected = visible.every(index => this.props.imagesData[index].isSelected);
            store.dispatch(updateImageData(this.props.imagesData.map((image, index) =>
                selected.has(index) ? {...image, isSelected: !allVisibleSelected} : image)));
            this.setState({lastClickedIndex: allVisibleSelected ? null : visible[visible.length - 1] ?? null});
            this.notifySelectionChanged(-1, -1);
            return;
        }
        // Check if all images are currently selected
        const allSelected = this.props.imagesData.every(img => img.isSelected);

        // If all are selected, deselect all; otherwise select all
        store.dispatch(selectAllImages(!allSelected));

        // Update last clicked index to the last image for potential Shift operations
        if (!allSelected && this.props.imagesData.length > 0) {
            this.setState({ lastClickedIndex: this.props.imagesData.length - 1 });
            // 全选 → 通知时间线显示全范围
            this.notifySelectionChanged(0, this.props.imagesData.length - 1);
        } else {
            // 取消全选 → 清空时间线选区
            this.notifySelectionChanged(-1, -1);
        }
    };

    private isRangeSelection = (): boolean => {
        // Check if there are consecutive selected images (range selection pattern)
        const selectedIndices = this.props.imagesData
            .map((img, index) => img.isSelected ? index : -1)
            .filter(index => index !== -1)
            .sort((a, b) => a - b);

        if (selectedIndices.length < 2) return false;
        
        // If all images are selected, it's considered a "select all" operation, not range
        const allSelected = selectedIndices.length === this.props.imagesData.length;
        if (allSelected) return false;

        // Check if indices are consecutive (range selection)
        for (let i = 1; i < selectedIndices.length; i++) {
            if (selectedIndices[i] !== selectedIndices[i - 1] + 1) {
                return false;
            }
        }
        return true;
    };

    private getFirstSelectedIndex = (): number => {
        if (this.selectionImages !== this.props.imagesData) {
            this.selectionImages = this.props.imagesData;
            this.firstSelectedIndex = this.props.imagesData.findIndex(img => img.isSelected);
        }
        return this.firstSelectedIndex;
    };

    private renderImagePreview = (visibleIndex: number, isScrolling: boolean, isVisible: boolean, style: React.CSSProperties) => {
        const index = this.getFilteredIndices()[visibleIndex];
        const imageData = this.props.imagesData[index];

        const aiState = this.props.imageAIStates?.get(imageData.id);
        const isInferred = aiState?.inferenceHistory?.some((r) => r.success) || false;

        return <ImagePreview
            key={index}
            style={style}
            size={{width: 150, height: 150}}
            isScrolling={isScrolling}
            isChecked={this.isImageChecked(index)}
            isInferred={isInferred}
            imageData={imageData}
            imageIndex={index}
            onClick={() => this.onClickHandler(index)}
            isSelected={this.props.activeImageIndex === index}
            isMultiSelected={imageData.isSelected}
            isFirstSelected={imageData.isSelected && index === this.getFirstSelectedIndex()}
        />
    };

    // eslint-disable-next-line complexity
    public render() {
        const { size, isDragActive } = this.state;
        const texts = LanguageConfig[this.props.language];
        const zh = this.props.language === Language.CHINESE;
        const availableTasks = TASKS.filter(({value}) => this.props.imagesData.some(image =>
            matchesImageFilters(image, 'all', 'all', value)));
        const indices = this.getFilteredIndices();
        return(
            <div
                className={classNames("ImagesList", { "drag-over": isDragActive })}
                ref={ref => this.imagesListRef = ref}
                onClick={() => ContextManager.switchCtx(ContextType.LEFT_NAVBAR)}
                onDragEnter={this.handleDragEnter}
                onDragOver={this.handleDragOver}
                onDragLeave={this.handleDragLeave}
                onDrop={this.handleDrop}
            >
                <div className='images-list-filters'>
                    <select aria-label={zh ? '按来源' : 'Source'} value={this.state.sourceFilter}
                        onChange={event => this.setState({sourceFilter: event.target.value as SourceFilter})}>
                        <option value='all'>{zh ? '按来源 · 全部' : 'Source · All'}</option>
                        <option value='manual'>{zh ? '人工标注' : 'Manual'}</option>
                        <option value='model'>{zh ? '模型标注' : 'Model'}</option>
                    </select>
                    <select aria-label={zh ? '按任务' : 'Task'} value={this.state.taskFilter}
                        onChange={event => this.setState({taskFilter: event.target.value as TaskFilter})}>
                        <option value='all'>{zh ? '按任务 · 全部' : 'Task · All'}</option>
                        {availableTasks.map(task => <option key={task.value} value={task.value}>{zh ? task.zh : task.en}</option>)}
                    </select>
                    <select aria-label={zh ? '按状态' : 'Status'} value={this.state.statusFilter}
                        onChange={event => this.setState({statusFilter: event.target.value as StatusFilter})}>
                        <option value='all'>{zh ? '按状态 · 全部' : 'Status · All'}</option>
                        <option value='unannotated'>{zh ? '未标注' : 'Unannotated'}</option>
                        <option value='annotated'>{zh ? '已标注' : 'Annotated'}</option>
                    </select>
                </div>
                {isDragActive && (
                    <div className="images-list-drop-overlay">
                        <img src="/ico/box-opened.png" alt="drop" draggable={false} />
                        <p>{texts.queueEmptyHint}</p>
                    </div>
                )}
                {this.props.imagesData.length === 0 && (
                    <div className="images-list-empty">
                        <img src="/ico/box-opened.png" alt="empty" draggable={false} />
                        <p className="images-list-empty-hint">{texts.queueEmptyHint}</p>
                    </div>
                )}
                {this.props.imagesData.length > 0 && indices.length === 0 &&
                    <div className='images-list-no-match' role='status'>{zh ? '没有符合筛选条件的图像' : 'No matching images'}</div>}
                {!!size && indices.length > 0 && <VirtualList
                    key={this.filteredRevision}
                    size={{width: size.width, height: Math.max(0, size.height - (Settings.EDITOR_TOP_NAVIGATION_BAR_HEIGHT_PX - 1))}}
                    childSize={{width: 150, height: 150}}
                    childCount={indices.length}
                    childRender={this.renderImagePreview}
                    overScanHeight={200}
                />}
            </div>
        )
    }
}

const mapDispatchToProps = {};

const mapStateToProps = (state: AppState) => ({
    activeImageIndex: state.labels.activeImageIndex,
    imagesData: state.labels.imagesData,
    activeLabelType: state.labels.activeLabelType,
    imageAIStates: state.ai.imageAIStates,
    language: state.general.language
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(ImagesList);
