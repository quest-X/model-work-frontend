import {generalReducer} from '../reducer';
import {updateActivePopupType, updateEraserFineMode, updateEraserMode, updateZoom} from '../actionCreators';
import {PopupWindowType} from '../../../data/enums/PopupWindowType';

it.each([
    PopupWindowType.CALL_MODEL,
    PopupWindowType.MODEL_INSPECTOR,
    PopupWindowType.OCR,
    null,
])('retains navigation and closing for %s', popup => {
    const current = generalReducer(undefined, updateActivePopupType(PopupWindowType.CALL_MODEL));
    expect(generalReducer(current, updateActivePopupType(popup)).activePopupType).toBe(popup);
});

it('starts with the eraser inactive and preserves its state changes', () => {
    const initial = generalReducer(undefined, updateEraserFineMode(true));
    expect(initial.eraserMode).toBe(false);
    const shown = generalReducer(initial, updateEraserMode(true));
    expect(shown.eraserMode).toBe(true);
    const hidden = generalReducer(shown, updateEraserMode(false));
    expect(hidden.eraserFineMode).toBe(true);
    expect(generalReducer(hidden, updateEraserMode(false))).toBe(hidden);
    expect(generalReducer(hidden, updateZoom(hidden.zoom))).toBe(hidden);
});

it('tracks popup target changes even when the popup type is unchanged', () => {
    const firstAction = updateActivePopupType(PopupWindowType.CALL_MODEL);
    const first = generalReducer(undefined, firstAction);
    expect(generalReducer(first, firstAction)).toBe(first);
    const targetAction = updateActivePopupType(PopupWindowType.CALL_MODEL, 'node-2', 'second', true);
    const second = generalReducer(first, targetAction);
    expect(second).not.toBe(first);
    expect(second.activePopupNodeId).toBe('node-2');
    expect(generalReducer(second, targetAction)).toBe(second);
});
