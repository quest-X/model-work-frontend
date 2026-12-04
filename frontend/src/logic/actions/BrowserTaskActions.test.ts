import {obbCorners} from './BrowserTaskActions';

it('converts OBB center, size, and radians into a four-point polygon', () => {
    const box = {x: 10, y: 20, w: 4, h: 2, angle: 0} as Parameters<typeof obbCorners>[0];
    expect(obbCorners(box)).toEqual([[8, 19], [12, 19], [12, 21], [8, 21]]);
    const turned = obbCorners({...box, angle: Math.PI / 2}, 2, 3);
    turned.forEach(([x, y], index) => {
        expect(x).toBeCloseTo([22, 22, 18, 18][index]);
        expect(y).toBeCloseTo([54, 66, 66, 54][index]);
    });
});
