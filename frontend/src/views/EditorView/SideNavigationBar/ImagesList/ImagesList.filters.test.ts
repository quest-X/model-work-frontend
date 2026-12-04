import {matchesImageFilters} from './ImagesList';
import {ImageDataUtil} from '../../../../utils/ImageDataUtil';
import {LabelUtil} from '../../../../utils/LabelUtil';
import {LabelStatus} from '../../../../data/enums/LabelStatus';

jest.mock('../../../../index', () => ({store: {dispatch: jest.fn()}}));

it('filters mixed, historical, OCR and temporary prompt annotations', () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['x'], 'image.png'));
    expect(matchesImageFilters(image, 'all', 'unannotated', 'all')).toBe(true);
    const manual = LabelUtil.createLabelRect('cat', {x: 1, y: 2, width: 3, height: 4});
    image.labelRects = [{...manual, isPrompt: true}];
    expect(matchesImageFilters(image, 'all', 'unannotated', 'all')).toBe(true);
    image.labelRects = [manual, {...manual, id: 'ocr', isCreatedByAI: true,
        status: LabelStatus.ACCEPTED, annotationSource: 'PaddleOCR'}];
    expect(matchesImageFilters(image, 'manual', 'annotated', 'detect')).toBe(true);
    expect(matchesImageFilters(image, 'model', 'annotated', 'ocr')).toBe(true);
    expect(matchesImageFilters(image, 'model', 'unannotated', 'all')).toBe(false);
    expect(matchesImageFilters(image, 'all', 'annotated', 'segment')).toBe(false);
    expect(matchesImageFilters(image, 'all', 'annotated', 'pose')).toBe(false);
    expect(matchesImageFilters(image, 'all', 'annotated', 'depth')).toBe(false);
});

it('matches source and task on the same annotation', () => {
    const image = ImageDataUtil.createImageDataFromFileData(new File(['x'], 'image.png'));
    const rect = LabelUtil.createLabelRect('object', {x: 1, y: 1, width: 2, height: 2});
    image.labelRects = [rect, {...rect, id: 'ocr', isCreatedByAI: true, annotationSource: 'PaddleOCR'}];
    expect(matchesImageFilters(image, 'manual', 'all', 'detect')).toBe(true);
    expect(matchesImageFilters(image, 'model', 'all', 'detect')).toBe(false);
    expect(matchesImageFilters(image, 'manual', 'all', 'ocr')).toBe(false);
    expect(matchesImageFilters(image, 'model', 'all', 'ocr')).toBe(true);
});
