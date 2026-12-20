// @vitest-environment jsdom
import type Parent from '../base/parent';
import { describe, expect, it } from 'vitest';
import { bootMuya, useMuyaHarness } from '../../__tests__/muyaHarness';
import { analyzeDetailsTags, isDetailsOpen, MU_DETAILS_FOLDED_CLASS, setDetailsOpen } from '../detailsFolding';

useMuyaHarness();

describe('analyzeDetailsTags', () => {
    it('detects unmatched open tags and the open boolean attribute', () => {
        expect(analyzeDetailsTags('<details>\n<summary>Closed</summary>')).toEqual({
            unmatchedClose: 0,
            unmatchedOpens: [false],
            isPureClose: false,
        });
        expect(analyzeDetailsTags('<details open>\n<summary>Open</summary>')).toEqual({
            unmatchedClose: 0,
            unmatchedOpens: [true],
            isPureClose: false,
        });
        expect(analyzeDetailsTags('<details title="open sesame">\n<summary>Closed</summary>')).toEqual({
            unmatchedClose: 0,
            unmatchedOpens: [false],
            isPureClose: false,
        });
    });

    it('treats self-contained balanced blocks as neutral and bare closers as pure close', () => {
        expect(analyzeDetailsTags('<details><summary>One</summary>Body</details>')).toEqual({
            unmatchedClose: 0,
            unmatchedOpens: [],
            isPureClose: false,
        });
        expect(analyzeDetailsTags('</details>')).toEqual({
            unmatchedClose: 1,
            unmatchedOpens: [],
            isPureClose: true,
        });
    });
});

describe('split <details> sibling folding', () => {
    it('hides blank-line-separated inner blocks until expanded and keeps nested details independently collapsed', () => {
        const md = [
            '<details>',
            '<summary><b>Outer</b></summary>',
            '',
            'Outer paragraph',
            '',
            '<details>',
            '<summary>Inner</summary>',
            '',
            'Inner paragraph',
            '',
            '</details>',
            '',
            '</details>',
            '',
            '<details open>',
            '<summary>Default open</summary>',
            '',
            'Visible paragraph',
            '',
            '</details>',
        ].join('\n');

        const muya = bootMuya(md);
        const blocks = [...muya.editor.scrollPage!.children.iterator()] as Parent[];
        const [outerOpen, outerBody, innerOpen, innerBody, innerClose, outerClose, defaultOpen, visibleBody, defaultClose] = blocks;

        expect(outerOpen.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(outerBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(innerOpen.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(innerBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(innerClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(outerClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);

        expect(defaultOpen.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(visibleBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(defaultClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);

        expect(isDetailsOpen(outerOpen)).toBe(false);
        setDetailsOpen(outerOpen, true);
        expect(outerBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(innerOpen.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(innerBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(innerClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
        expect(outerClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);

        setDetailsOpen(innerOpen, true);
        expect(innerBody.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
        expect(innerClose.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);
    });

    it('reacts to the DOM toggle event on a split opener after attachment', () => {
        const md = [
            '<details>',
            '<summary>Toggle me</summary>',
            '',
            'Hidden body',
            '',
            '</details>',
        ].join('\n');

        const muya = bootMuya(md);
        const [opener, body] = [...muya.editor.scrollPage!.children.iterator()] as Parent[];
        expect(body.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(true);

        const detailsEl = opener.domNode!.querySelector('details')!;
        detailsEl.open = true;
        detailsEl.dispatchEvent(new Event('toggle'));

        expect(isDetailsOpen(opener)).toBe(true);
        expect(body.domNode!.classList.contains(MU_DETAILS_FOLDED_CLASS)).toBe(false);
    });
});
