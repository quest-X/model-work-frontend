import {topDigit} from './BrowserMnist';

it('computes the top digit and normalized confidence from logits', () => {
    expect(topDigit([0, 0, 0, 0, 0, 5, 0, 0, 0, 0])).toEqual({
        digit: 5, confidence: expect.closeTo(Math.exp(5) / (Math.exp(5) + 9), 7),
    });
    expect(() => topDigit([1, 2])).toThrow('invalid result');
});
