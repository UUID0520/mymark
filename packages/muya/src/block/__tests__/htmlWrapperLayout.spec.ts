// @vitest-environment jsdom
import type Parent from '../base/parent';
import { describe, expect, it } from 'vitest';
import { bootMuya, useMuyaHarness } from '../../__tests__/muyaHarness';
import { MU_HTML_WRAPPER_MARKER_CLASS, parsePureWrapperHtmlBlock } from '../htmlWrapperLayout';

useMuyaHarness();

describe('parsePureWrapperHtmlBlock', () => {
    it('extracts alignment from div align, inline style, and center tags', () => {
        expect(parsePureWrapperHtmlBlock('<div align="center">')).toEqual({
            kind: 'open',
            tag: 'div',
            align: 'center',
        });
        expect(parsePureWrapperHtmlBlock('<div style="color: red; text-align: right;">')).toEqual({
            kind: 'open',
            tag: 'div',
            align: 'right',
        });
        expect(parsePureWrapperHtmlBlock('<center>')).toEqual({
            kind: 'open',
            tag: 'center',
            align: 'center',
        });
        expect(parsePureWrapperHtmlBlock('</div>')).toEqual({
            kind: 'close',
            tag: 'div',
            align: null,
        });
    });

    it('ignores balanced or non-wrapper HTML blocks', () => {
        expect(parsePureWrapperHtmlBlock('<div>hello</div>')).toBeNull();
        expect(parsePureWrapperHtmlBlock('<details>')).toBeNull();
    });
});

describe('split HTML wrapper blocks', () => {
    it('hides paired empty wrapper markers and propagates alignment across blank lines', () => {
        const md = [
            '<div align="center">',
            '',
            '**Centered heading**',
            '',
            'Centered body',
            '',
            '</div>',
            '',
            'Outside paragraph',
        ].join('\n');

        const muya = bootMuya(md);
        const [opener, first, second, closer, outside] = [...muya.editor.scrollPage!.children.iterator()] as Parent[];

        expect(opener.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(closer.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(first.domNode!.classList.contains('mu-html-align-center')).toBe(true);
        expect(second.domNode!.classList.contains('mu-html-align-center')).toBe(true);
        expect(outside.domNode!.classList.contains('mu-html-align-center')).toBe(false);
    });

    it('supports nested alignment overrides without hiding unpaired openers', () => {
        const md = [
            '<div align="center">',
            '',
            'Outer',
            '',
            '<div align="right">',
            '',
            'Inner',
            '',
            '</div>',
            '',
            '</div>',
            '',
            '<div align="left">',
        ].join('\n');

        const muya = bootMuya(md);
        const blocks = [...muya.editor.scrollPage!.children.iterator()] as Parent[];
        const [outerOpen, outerBody, innerOpen, innerBody, innerClose, outerClose, strayOpen] = blocks;

        expect(outerOpen.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(outerClose.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(innerOpen.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(innerClose.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(true);
        expect(outerBody.domNode!.classList.contains('mu-html-align-center')).toBe(true);
        expect(innerBody.domNode!.classList.contains('mu-html-align-right')).toBe(true);
        expect(innerBody.domNode!.classList.contains('mu-html-align-center')).toBe(false);
        expect(strayOpen.domNode!.classList.contains(MU_HTML_WRAPPER_MARKER_CLASS)).toBe(false);
    });
});
