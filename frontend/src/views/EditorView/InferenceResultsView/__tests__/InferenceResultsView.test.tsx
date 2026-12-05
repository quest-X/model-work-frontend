import {waitFor} from '@testing-library/react';
import {FrameExtractorService} from '../../../../services/FrameExtractorService';
import {VideoThumbnailService} from '../../../../services/VideoThumbnailService';
import {EditorModel} from '../../../../staticModels/EditorModel';
import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {Provider} from 'react-redux';
import configureStore from '../../../../configureStore';
import {store} from '../../../../index';
import {EditorActions} from '../../../../logic/actions/EditorActions';
import {SegmentationResult} from '../../../../store/ai/types';
import {updateSegmentationResults} from '../../../../store/ai/actionCreators';
import {updateActiveImageIndex, updateImageData, updateLabelNames} from '../../../../store/labels/actionCreators';
import {updateLanguage} from '../../../../store/general/actionCreators';
import {addVideoData, updateActiveVideoIndex, updateVideoMode} from '../../../../store/video/actionCreators';
import {Language} from '../../../../data/LanguageConfig';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../../utils/LabelUtil';
import {inferenceThumbnailCache} from '../../../../utils/InferenceThumbnailCache';
import {BROWSER_DIGIT_MODEL} from '../../../../demo/DemoInferenceCatalog';
import InferenceResultsView from '../InferenceResultsView';

jest.mock('../../../../index', () => ({store: {dispatch: jest.fn(), getState: jest.fn()}}));

let testStore: ReturnType<typeof configureStore>;
const result = (name: string, x = 0): SegmentationResult => ({
    class_id: 1, class_name: name, confidence: 0.9,
    bbox: {x1: x, y1: 0, x2: x + 10, y2: 10, width: 10, height: 10},
    mask: {area: 100},
});
const polygon = (id: string, x = 0) => ({
    ...LabelUtil.createLabelPolygon('person', [
        {x, y: 0}, {x: x + 10, y: 0}, {x: x + 10, y: 10}, {x, y: 10},
    ]),
    id, isCreatedByAI: true,
});
const image = () => ({
    ...ImageDataUtil.createImageDataFromFileData(new File(['image'], 'image.jpg')),
    id: 'active-image',
});

beforeEach(() => {
    testStore = configureStore();
    jest.mocked(store.dispatch).mockImplementation(testStore.dispatch);
    jest.mocked(store.getState).mockImplementation(testStore.getState);
    jest.spyOn(EditorActions, 'fullRender').mockImplementation(() => undefined);
    jest.spyOn(inferenceThumbnailCache, 'get').mockReturnValue('blob:thumbnail');
    testStore.dispatch(updateLanguage(Language.ENGLISH));
    testStore.dispatch(updateLabelNames([{id: 'person', name: 'person'}]));
    testStore.dispatch(updateActiveImageIndex(0));
});

afterEach(() => jest.restoreAllMocks());

it('shows the empty state for a standalone digit classification', () => {
    testStore.dispatch(updateImageData([{...image(), digitClassification: {digit: 0, confidence: .9876}}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);
    expect(screen.queryByRole('heading', {name: 'Handwritten digit classification'})).not.toBeInTheDocument();
    expect(screen.getByText('No inference results')).toBeInTheDocument();
});

it('shows the MNIST digit and confidence once when the inference has a target card', () => {
    const rect = {...LabelUtil.createLabelRect('digit', {x: 4, y: 3, width: 18, height: 22}),
        isCreatedByAI: true, annotationModel: BROWSER_DIGIT_MODEL, confidence: .9876};
    testStore.dispatch(updateLabelNames([{id: 'digit', name: '0'}]));
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect],
        digitClassification: {digit: 0, confidence: .9876}}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.queryByRole('heading', {name: 'Handwritten digit classification'})).not.toBeInTheDocument();
    expect(screen.getByText('0', {selector: '.ClassName'})).toBeInTheDocument();
    expect(screen.getByText('98.8%')).toBeInTheDocument();
    expect(screen.getByText('18 × 22')).toBeInTheDocument();
});

it('deletes the selected cached result after class filtering, preserving hidden results and other images', () => {
    const active = {...image(), labelPolygons: [polygon('selected'), polygon('neighbor', 20)]};
    const hidden = result('removed-class');
    const selected = result('person');
    const neighbor = result('person', 20);
    const otherImage = [result('person', 50)];
    testStore.dispatch(updateImageData([active]));
    testStore.dispatch(updateSegmentationResults(otherImage, 'other-image'));
    testStore.dispatch(updateSegmentationResults([hidden, selected, neighbor], active.id));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    fireEvent.click(screen.getAllByTitle('删除此推理结果')[0]);

    expect(testStore.getState().ai.imageSegmentationResults.get(active.id)).toEqual([hidden, neighbor]);
    expect(testStore.getState().ai.imageSegmentationResults.get('other-image')).toBe(otherImage);
    expect(testStore.getState().labels.imagesData[0].labelPolygons.map(p => p.id)).toEqual(['neighbor']);
    expect(screen.getAllByTitle('删除此推理结果')).toHaveLength(1);
});

it.each(['All', 'Detection'])('deletes a detection in the %s tab without removing an unrelated cache entry', tab => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 30, y: 0, width: 10, height: 10}), id: 'rect', isCreatedByAI: true};
    const active = {...image(), labelRects: [rect], labelPolygons: [polygon('segment')]};
    const cached = [result('person'), result('removed-class')];
    testStore.dispatch(updateImageData([active]));
    testStore.dispatch(updateSegmentationResults(cached, active.id));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    fireEvent.click(screen.getByRole('button', {name: tab}));
    const deleteButtons = screen.getAllByTitle('删除此推理结果');
    fireEvent.click(deleteButtons[deleteButtons.length - 1]);

    expect(testStore.getState().ai.imageSegmentationResults.get(active.id)).toBe(cached);
    expect(testStore.getState().labels.imagesData[0].labelRects).toEqual([]);
    expect(testStore.getState().labels.imagesData[0].labelPolygons.map(p => p.id)).toEqual(['segment']);
});

it('shows unrecorded confidence instead of 0% for an AI detection without a score', () => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 30, y: 0, width: 10, height: 10}),
        id: 'rect-without-score', isCreatedByAI: true, confidence: undefined};
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect]}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getAllByText('--')).toHaveLength(1);
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
});

it('shows the external model source when an AI detection has no confidence', () => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 30, y: 0, width: 10, height: 10}),
        id: 'rect-with-source', isCreatedByAI: true, confidence: undefined,
        annotationSource: 'DeepSeek', annotationModel: 'deepseek-v4.1-flash-1017'};
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect]}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getByText('deepseek-v4.1-flash-1017')).toBeInTheDocument();
    expect(screen.queryByText('DeepSeek')).not.toBeInTheDocument();
    expect(screen.queryByText('--')).not.toBeInTheDocument();
    expect(screen.getByTitle('deepseek-v4.1-flash-1017')).toBeInTheDocument();
});

it('shows depth and detection cards without a saved digit classification card', () => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 30, y: 0, width: 10, height: 10}),
        id: 'rect-before-depth', isCreatedByAI: true, confidence: .93};
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect],
        digitClassification: {digit: 5, confidence: .4307}}]));
    render(<Provider store={testStore}><InferenceResultsView
        depth={{modelName: 'yolo26n-depth.onnx', range: [.59, 2.36],
            sourceWidth: 640, sourceHeight: 428, resultWidth: 640, resultHeight: 428,
            visualization: {colormap: 'jet', depthViz: 'disparity', depthAlpha: .65}}}
        depthPreview="data:image/png;base64,depth"/></Provider>);

    expect(screen.getByRole('region', {name: 'Depth estimation result'})).toBeInTheDocument();
    expect(screen.getByRole('img', {name: 'Depth estimation result'})).toBeInTheDocument();
    expect(screen.queryByRole('heading', {name: 'Handwritten digit classification'})).not.toBeInTheDocument();
    expect(screen.getByText('person')).toBeInTheDocument();
    expect(screen.getByText('93.0%')).toBeInTheDocument();
});

it('shows OBB geometry and numbers two targets of the same class separately', () => {
    const obb = {...polygon('plane'), vertices: [
        {x: 10, y: 20}, {x: 50, y: 20}, {x: 50, y: 40}, {x: 10, y: 40},
    ], confidence: .942, extra: {obb: {classId: 0, modelName: 'yolo26n-obb.onnx'}}};
    const second = {...polygon('plane-2'), extra: obb.extra};
    testStore.dispatch(updateImageData([{...image(), labelPolygons: [obb, second]}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getAllByText('Class ID:')).toHaveLength(2);
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.getByText('(30, 30) px')).toBeInTheDocument();
    expect(screen.getByText('40 × 20 px')).toBeInTheDocument();
    expect(screen.getAllByText('0.0°')).toHaveLength(2);
    expect(screen.queryByText('Bounds:')).not.toBeInTheDocument();
    expect(screen.getAllByText('Corners:')).toHaveLength(2);
    expect(screen.getByText(/\(10, 20\).*\(50, 40\)/)).toBeInTheDocument();
    expect(screen.getByText('800 px²')).toBeInTheDocument();
});

it('keeps earlier saved OBB results visible after another segmentation model updates the cache', () => {
    const latest = polygon('latest-segment');
    const earlier = {...polygon('earlier-obb', 30),
        extra: {obb: {classId: 0, modelName: 'yolo26n-obb.onnx'}}};
    const active = {...image(), labelPolygons: [latest, earlier]};
    testStore.dispatch(updateImageData([active]));
    testStore.dispatch(updateSegmentationResults([result('person')], active.id));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getAllByTitle('删除此推理结果')).toHaveLength(2);
    expect(screen.getAllByText('yolo26n-obb.onnx')).toHaveLength(2);
    fireEvent.click(screen.getAllByTitle('删除此推理结果')[1]);
    expect(testStore.getState().labels.imagesData[0].labelPolygons.map(p => p.id)).toEqual(['latest-segment']);
    expect(testStore.getState().ai.imageSegmentationResults.get(active.id)).toHaveLength(1);
});

it('deletes the cached model polygon when two models predict the same class at the same position', () => {
    const older = {...polygon('obb'), extra: {obb: {classId: 0, modelName: 'yolo26n-obb.onnx'}}};
    const newer = {...polygon('segment'), extra: {browserSegmentationModel: 'yolo26n-seg.onnx'}};
    const active = {...image(), labelPolygons: [older, newer]};
    testStore.dispatch(updateImageData([active]));
    testStore.dispatch(updateSegmentationResults([
        {...result('person'), modelName: 'yolo26n-seg.onnx'},
    ], active.id));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getAllByTitle('删除此推理结果')).toHaveLength(2);
    fireEvent.click(screen.getAllByTitle('删除此推理结果')[0]);
    expect(testStore.getState().labels.imagesData[0].labelPolygons.map(p => p.id)).toEqual(['obb']);
});

it('shows the stored Pose keypoint coordinates and confidence, including low scores', () => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 10, y: 10, width: 50, height: 70}),
        isCreatedByAI: true, confidence: .925, annotationModel: 'yolo26n-pose.onnx',
        sourceClassId: 0, poseKeypoints: [
            {index: 0, x: 20, y: 20, confidence: .9},
            {index: 1, x: 30, y: 20, confidence: .1},
            {index: 2, x: 40, y: 30, confidence: .8},
        ]};
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect]}]));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    expect(screen.getByText(/Predicted keypoints.*2\/3/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Predicted keypoints.*2\/3/));
    expect(screen.getByText('left_eye')).toBeInTheDocument();
    expect(screen.getByText('(30.0, 20.0)')).toBeInTheDocument();
    expect(screen.getByText('10.0%')).toBeInTheDocument();
    expect(screen.getByText('yolo26n-pose.onnx')).toBeInTheDocument();
});

it('deletes the exact fallback polygon when two annotations have the same class and center', () => {
    const active = {...image(), labelPolygons: [polygon('first'), polygon('second')]};
    const cached = [result('removed-class')];
    testStore.dispatch(updateImageData([active]));
    testStore.dispatch(updateSegmentationResults(cached, active.id));
    render(<Provider store={testStore}><InferenceResultsView/></Provider>);

    fireEvent.click(screen.getAllByTitle('删除此推理结果')[1]);

    expect(testStore.getState().labels.imagesData[0].labelPolygons.map(p => p.id)).toEqual(['first']);
    expect(testStore.getState().ai.imageSegmentationResults.get(active.id)).toBe(cached);
});

it('selects and highlights the exact fallback polygon rather than a nearest-neighbor tie', () => {
    testStore.dispatch(updateImageData([{...image(), labelPolygons: [polygon('first'), polygon('second')]}]));
    const {container} = render(<Provider store={testStore}><InferenceResultsView/></Provider>);
    const second = container.querySelectorAll('.SegmentationResultItem')[1];

    fireEvent.mouseEnter(second);
    expect(testStore.getState().labels.activeLabelId).toBe('second');
    fireEvent.mouseLeave(second);
    expect(testStore.getState().labels.activeLabelId).toBeNull();
    fireEvent.click(second);
    expect(testStore.getState().labels.activeLabelId).toBe('second');
});


it('builds a live preview from its inference frame without seeking the playing video', async () => {
    const first = {...image(), id: 'playback-frame', fileData: new File([], 'frame_000000.jpg')};
    const second = {...image(), id: 'inferred-frame', fileData: new File([], 'frame_000001.jpg'),
        labelRects: [{...LabelUtil.createLabelRect('person', {x: 10, y: 10, width: 20, height: 20}), isCreatedByAI: true}]};
    testStore.dispatch(updateImageData([first, second]));
    const nativeVideo = {currentTime: 0.4};
    EditorModel.videoElement = nativeVideo as HTMLVideoElement;
    EditorModel.videoSessionId = 'original-session';
    const fetch = jest.spyOn(FrameExtractorService, 'fetchFrameRange').mockResolvedValue([new File(['jpeg'], 'frame_000002.jpg')]);
    jest.mocked(inferenceThumbnailCache.get).mockReturnValue(undefined);
    const originalImage = global.Image;
    const originalCreateUrl = URL.createObjectURL;
    const originalRevokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:preview-frame');
    URL.revokeObjectURL = jest.fn();
    global.Image = class {
        onload: () => void;
        set src(_value: string) { queueMicrotask(() => this.onload()); }
    } as unknown as typeof Image;
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: jest.fn()} as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['thumb'], {type: 'image/jpeg'})));
    try {
        render(<Provider store={testStore}><InferenceResultsView previewImageId='inferred-frame'/></Provider>);
        await waitFor(() => expect(document.querySelector('.ThumbnailImage')).not.toBeNull());
        expect(fetch).toHaveBeenCalledWith('original-session', 1, 1);
        expect(document.querySelector('.InferenceResultsView')).toHaveAttribute('data-preview-frame', '2');
        expect(nativeVideo.currentTime).toBe(0.4);
    } finally {
        global.Image = originalImage;
        URL.createObjectURL = originalCreateUrl;
        URL.revokeObjectURL = originalRevokeUrl;
        EditorModel.videoElement = null;
        EditorModel.videoSessionId = '';
    }
});

it('crops native video results from the requested frame even when playback is on another frame', async () => {
    const source = new File(['video'], 'video.mov', {type: 'video/quicktime'});
    const first = {...image(), id: 'playback-frame', fileData: new File([], 'frame_000000.jpg')};
    const second = {...image(), id: 'inferred-frame', fileData: new File([], 'frame_000001.jpg'),
        labelRects: [{...LabelUtil.createLabelRect('person', {x: 210, y: 110, width: 60, height: 80}), isCreatedByAI: true}]};
    testStore.dispatch(updateVideoMode(true));
    testStore.dispatch(addVideoData({
        id: 'native-video', fileData: source, loadStatus: true, duration: 1, fps: 30, totalFrames: 30,
        videoSize: {width: 1920, height: 1080}, currentFrame: 0, currentTime: 0, isPlaying: true, frames: new Map(),
    }));
    testStore.dispatch(updateActiveVideoIndex(0));
    testStore.dispatch(updateImageData([first, second]));
    const frame = document.createElement('canvas');
    const drawImage = jest.fn();
    const capture = jest.spyOn(VideoThumbnailService, 'captureFullFrame').mockResolvedValue(frame);
    jest.mocked(inferenceThumbnailCache.get).mockReturnValue(undefined);
    jest.spyOn(inferenceThumbnailCache, 'getOrCreate').mockImplementation(async (_key, crop) =>
        await crop() ? 'blob:native-crop' : null);
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage} as unknown as CanvasRenderingContext2D);
    jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['crop'], {type: 'image/jpeg'})));

    const {container, unmount} = render(<Provider store={testStore}><InferenceResultsView previewImageId={second.id}/></Provider>);
    await waitFor(() => expect(container.querySelector('.ThumbnailImage')).toHaveAttribute('src', 'blob:native-crop'));
    expect(capture).toHaveBeenCalledWith(source, 1 / 30, expect.any(AbortSignal));
    expect(drawImage).toHaveBeenCalledWith(frame, 210, 110, 60, 80, 0, 0, 60, 60);
    const [, , signal] = capture.mock.calls[0];
    unmount();
    expect(signal.aborted).toBe(true);
});

it('sends the clicked result to the canvas preview without selecting the result', async () => {
    const rect = {...LabelUtil.createLabelRect('person', {x: 30, y: 0, width: 10, height: 10}),
        id: 'preview-rect', isCreatedByAI: true, confidence: 0.9};
    testStore.dispatch(updateImageData([{...image(), labelRects: [rect]}]));
    const onPreviewResult = jest.fn();
    render(<Provider store={testStore}><InferenceResultsView onPreviewResult={onPreviewResult}/></Provider>);

    fireEvent.click(await screen.findByRole('button', {name: 'View image'}));
    expect(onPreviewResult).toHaveBeenCalledWith(expect.objectContaining({
        result: expect.objectContaining({bbox: expect.objectContaining({x1: 30, x2: 40})}),
        image: expect.objectContaining({id: image().id}),
    }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(testStore.getState().labels.activeLabelId).toBeNull();
});
