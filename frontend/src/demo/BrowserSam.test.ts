import {maskToPolygon} from './BrowserSam';

describe('SAM mask conversion', () => {
    it('returns no polygon for an empty mask', () => {
        expect(maskToPolygon(new Uint8Array(100), 10, 10)).toEqual([]);
    });
    it('follows the largest connected component inside the image', () => {
        const mask = new Uint8Array(100);
        for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) mask[y * 10 + x] = 1;
        mask[0] = 1;
        const polygon = maskToPolygon(mask, 10, 10);
        expect(polygon.length).toBeGreaterThan(3);
        expect(polygon.every(([x, y]) => x >= 2 && x <= 8 && y >= 1 && y <= 6)).toBe(true);
    });
});
