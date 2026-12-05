import {LabelActions} from '../../actions/LabelActions';
import {store} from '../../../index';
import {updateActiveImageIndex, updateActiveLabelId, updateImageData, updateLabelNames, updateSelectedLabelIds} from '../../../store/labels/actionCreators';
import {EditorContext} from '../../hotkey/EditorContext';
import {ImageData} from '../../../store/labels/types';
import {LabelUtil} from '../../../utils/LabelUtil';
import {UndoActions} from '../../actions/UndoActions';
import {updateSegmentationResults} from '../../../store/ai/actionCreators';

const imageData = (
    id: string,
    deletedLabelId: string,
    retainedLabelId: string
): ImageData => ({
    id,
    fileData: new File(['image'], `${id}.jpg`, {type: 'image/jpeg'}),
    loadStatus: true,
    labelRects: [
        LabelUtil.createLabelRect(deletedLabelId, {x: 1, y: 1, width: 10, height: 10}),
        LabelUtil.createLabelRect(retainedLabelId, {x: 2, y: 2, width: 20, height: 20}),
    ],
    labelPoints: [
        LabelUtil.createLabelPoint(deletedLabelId, {x: 3, y: 3}),
        LabelUtil.createLabelPoint(retainedLabelId, {x: 4, y: 4}),
    ],
    labelLines: [
        LabelUtil.createLabelLine(deletedLabelId, {
            start: {x: 5, y: 5},
            end: {x: 6, y: 6},
        }),
        LabelUtil.createLabelLine(retainedLabelId, {
            start: {x: 7, y: 7},
            end: {x: 8, y: 8},
        }),
    ],
    labelPolygons: [
        LabelUtil.createLabelPolygon(deletedLabelId, [
            {x: 0, y: 0},
            {x: 10, y: 0},
            {x: 10, y: 10},
        ]),
        LabelUtil.createLabelPolygon(retainedLabelId, [
            {x: 20, y: 20},
            {x: 30, y: 20},
            {x: 30, y: 30},
        ]),
    ],
    labelNameIds: [deletedLabelId, retainedLabelId],
    isVisitedByRoboflowAPI: false,
});

describe('LabelActions label deletion cascade', () => {
    it('clears editable annotations, digit classification and segmentation caches in one undo step', () => {
        const cat = LabelUtil.createLabelName('cat');
        const dog = LabelUtil.createLabelName('dog');
        const first = {...imageData('first', cat.id, dog.id), isSelected: true,
            digitClassification: {digit: 4, confidence: .9}};
        first.labelRects[0].isVisible = false;
        const second = {...imageData('second', cat.id, dog.id), isSelected: false};
        store.dispatch(updateLabelNames([cat, dog]));
        store.dispatch(updateImageData([first, second]));
        const keptCache = [{class_id: 1, class_name: 'dog', confidence: .8,
            bbox: {x1: 0, y1: 0, x2: 6, y2: 6, width: 6, height: 6}, mask: {area: 36}}];
        const removedCache = [{...keptCache[0], class_id: 0, class_name: 'cat'}];
        store.dispatch(updateSegmentationResults(keptCache, second.id));
        store.dispatch(updateSegmentationResults(removedCache, first.id));
        UndoActions.clear();

        LabelActions.deleteLabelsFromSelectedMedia();
        const state = store.getState().labels;
        expect(state.imagesData).toEqual([{...first, labelRects: [], labelPoints: [],
            labelLines: [], labelPolygons: [], labelNameIds: [], digitClassification: undefined,
            annotationClearRevision: 1}, second]);
        expect(state.imagesData[0].fileData).toBe(first.fileData);
        expect(state.imagesData[1]).toBe(second);
        expect(state.labels).toEqual([cat, dog]);
        expect(store.getState().ai.imageSegmentationResults.get(first.id)).toBeUndefined();
        expect(store.getState().ai.imageSegmentationResults.get(second.id)).toBe(keptCache);
        expect(store.getState().ai.segmentationResults).toEqual([]);

        LabelActions.deleteLabelsFromSelectedMedia();
        UndoActions.undo();
        expect(store.getState().labels.imagesData).toEqual([first, second]);
        expect(store.getState().ai.imageSegmentationResults.get(first.id)).toBe(removedCache);
        expect(store.getState().ai.segmentationResults).toBe(removedCache);
        expect(UndoActions.canUndo()).toBe(false);
    });

    it('clears and restores a depth-only frame and a segmentation-cache-only frame', () => {
        const empty = {...imageData('depth-only', 'cat', 'dog'), isSelected: true,
            labelRects: [], labelPoints: [], labelLines: [], labelPolygons: [], labelNameIds: []};
        const depth = {...empty, depthEstimate: {
            preview: 'data:image/jpeg;base64,preview', modelName: 'depth',
            range: [1, 3] as [number, number], sourceWidth: 100, sourceHeight: 100,
            resultWidth: 1, resultHeight: 1, depthSamples: new Uint16Array([42]),
            visualization: {colormap: 'turbo', depthViz: 'color', depthAlpha: 1},
        }};
        const cacheOnly = {...empty, id: 'cache-only'};
        const cache = [{class_id: 0, class_name: 'cat', confidence: .8,
            bbox: {x1: 0, y1: 0, x2: 6, y2: 6, width: 6, height: 6}, mask: {area: 36}}];
        store.dispatch(updateImageData([depth, cacheOnly]));
        store.dispatch(updateSegmentationResults(cache, cacheOnly.id));
        UndoActions.clear();

        LabelActions.deleteLabelsFromSelectedMedia();
        expect(store.getState().labels.imagesData[0].depthEstimate).toBeUndefined();
        expect(store.getState().ai.imageSegmentationResults.has(cacheOnly.id)).toBe(false);
        UndoActions.undo();
        expect(store.getState().labels.imagesData[0].depthEstimate).toBe(depth.depthEstimate);
        expect(store.getState().ai.imageSegmentationResults.get(cacheOnly.id)).toBe(cache);
        expect(UndoActions.canUndo()).toBe(false);
    });

    it('deletes every annotation using the removed label across all images', () => {
        const deletedLabel = LabelUtil.createLabelName('deleted');
        const retainedLabel = LabelUtil.createLabelName('retained');
        store.dispatch(updateLabelNames([deletedLabel, retainedLabel]));
        store.dispatch(updateImageData([
            imageData('image-1', deletedLabel.id, retainedLabel.id),
            imageData('image-2', deletedLabel.id, retainedLabel.id),
        ]));

        LabelActions.removeLabelNames([deletedLabel.id]);

        store.getState().labels.imagesData.forEach(image => {
            expect(image.labelRects).toHaveLength(1);
            expect(image.labelPoints).toHaveLength(1);
            expect(image.labelLines).toHaveLength(1);
            expect(image.labelPolygons).toHaveLength(1);
            expect(image.labelNameIds).toEqual([retainedLabel.id]);
            [
                ...image.labelRects,
                ...image.labelPoints,
                ...image.labelLines,
                ...image.labelPolygons,
            ].forEach(annotation => expect(annotation.labelId).toBe(retainedLabel.id));
        });
    });

    it('deletes a Pose rectangle together with only its own keypoints', () => {
        const first = {...LabelUtil.createLabelRect(null, {x: 1, y: 1, width: 10, height: 10}),
            poseGroupId: 'first'};
        const second = {...LabelUtil.createLabelRect(null, {x: 20, y: 20, width: 10, height: 10}),
            poseGroupId: 'second'};
        const firstPoint = {...LabelUtil.createLabelPoint(null, {x: 3, y: 3}), poseGroupId: 'first'};
        const secondPoint = {...LabelUtil.createLabelPoint(null, {x: 23, y: 23}), poseGroupId: 'second'};
        const manualPoint = LabelUtil.createLabelPoint(null, {x: 50, y: 50});
        store.dispatch(updateImageData([{
            ...imageData('pose-image', 'deleted', 'retained'),
            labelRects: [first, second], labelPoints: [firstPoint, secondPoint, manualPoint],
        }]));

        LabelActions.deleteRectLabelById('pose-image', first.id);

        const saved = store.getState().labels.imagesData[0];
        expect(saved.labelRects.map(rect => rect.id)).toEqual([second.id]);
        expect(saved.labelPoints.map(point => point.id)).toEqual([secondPoint.id, manualPoint.id]);
    });

    it('deletes every selected annotation with Backspace and keeps unrelated labels', () => {
        const image = imageData('selected-image', 'cat', 'dog');
        const first = {...image.labelRects[0], poseGroupId: 'pose-1'};
        const keypoint = {...image.labelPoints[0], poseGroupId: 'pose-1'};
        store.dispatch(updateImageData([{...image, labelRects: [first, image.labelRects[1]],
            labelPoints: [keypoint, image.labelPoints[1]]}]));
        store.dispatch(updateActiveImageIndex(0));
        store.dispatch(updateActiveLabelId(first.id));
        store.dispatch(updateSelectedLabelIds([first.id, image.labelPolygons[0].id]));
        const preventDefault = jest.fn();
        EditorContext.getActions().find(action => action.keyCombo.join('+') === 'Backspace')
            ?.action({preventDefault} as unknown as KeyboardEvent);
        const saved = store.getState().labels.imagesData[0];
        expect(preventDefault).toHaveBeenCalled();
        expect(saved.labelRects.map(label => label.id)).toEqual([image.labelRects[1].id]);
        expect(saved.labelPoints.map(label => label.id)).toEqual([image.labelPoints[1].id]);
        expect(saved.labelPolygons.map(label => label.id)).toEqual([image.labelPolygons[1].id]);
        expect(store.getState().labels.selectedLabelIds).toEqual([]);
        expect(store.getState().labels.activeLabelId).toBeNull();
    });
});
