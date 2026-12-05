import {classifyDigitScores, findDigitBounds} from './BrowserDigitClassifier';

it('maps the winning class to a digit and normalizes the model scores', () => {
    const scores = new Float32Array(10).fill(100);
    scores[0] = 102;
    const result = classifyDigitScores(scores);
    expect(result.digit).toBe(0);
    expect(result.confidence).toBeCloseTo(1 / (1 + 9 * Math.exp(-2)), 12);
    expect(() => classifyDigitScores(new Float32Array(9))).toThrow('ten finite digit scores');
});

it('bounds the lit strokes in source pixels and clips padding at the edge', () => {
    const pixels = new Float32Array(28 * 28);
    expect(findDigitBounds(pixels, 56, 28)).toBeNull();
    pixels[0] = .1;
    pixels[2 * 28] = .8;
    pixels[5 * 28 + 3] = 1;
    expect(findDigitBounds(pixels, 56, 28)).toEqual({x: 0, y: 1, width: 10, height: 6});
});
