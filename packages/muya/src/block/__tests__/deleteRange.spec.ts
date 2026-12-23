import { describe, expect, it } from 'vitest';
import { lineDeletionRange, sentenceDeletionRange } from '../deleteRange';

function deleteText(text: string, [start, end]: [number, number]) {
    return text.slice(0, start) + text.slice(end);
}

describe('line deletion', () => {
    it.each([
        [0, 'beta\ngamma'],
        [5, 'beta\ngamma'],
        [6, 'alpha\ngamma'],
        [9, 'alpha\ngamma'],
        [15, 'alpha\nbeta'],
    ])('preserves neighbouring lines when deleting at offset %i', (offset, expected) => {
        const text = 'alpha\nbeta\ngamma';
        expect(deleteText(text, lineDeletionRange(text, offset))).toBe(expected);
    });

    it('removes an empty first or final line without touching adjacent text', () => {
        expect(deleteText('\na', lineDeletionRange('\na', 0))).toBe('a');
        expect(deleteText('a\n', lineDeletionRange('a\n', 2))).toBe('a');
    });
});

describe('sentence deletion', () => {
    it.each([
        [0, 'Second sentence. Last one.'],
        [17, 'First sentence.  Last one.'],
        [41, 'First sentence.  Second sentence.'],
    ])('preserves spacing between surviving English sentences at offset %i', (offset, expected) => {
        const text = 'First sentence.  Second sentence. Last one.';
        expect(deleteText(text, sentenceDeletionRange(text, offset))).toBe(expected);
    });

    it('recognizes Chinese sentence boundaries without intervening spaces', () => {
        const text = '甲完成了。乙待确认！丙已发布。';
        expect(deleteText(text, sentenceDeletionRange(text, 5))).toBe('甲完成了。丙已发布。');
    });
});
