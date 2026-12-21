import type { VirtualElement } from '@floating-ui/dom';
import type Format from '../../../block/base/format';
import type { Token } from '../../../inline/model/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Muya } from '../../../muya';
// @vitest-environment happy-dom
import { SelectionType } from '../../../selection/types';
import { InlineFormatToolbar } from '../index';

// The toolbar must perceive inline-format changes itself and update its
// active-state highlight, rather than the engine telling it to. Any format
// change — including ones applied OUTSIDE the toolbar (the desktop Format menu,
// a command, a keyboard shortcut) — ends in a selection update that
// re-broadcasts the selection's current formats via `selection-change`. While
// the toolbar is open it listens for that and re-renders, so e.g. bolding the
// selection from the menu lights up the bold button.

const bootedHosts: HTMLElement[] = [];

beforeEach(() => {
    window.MUYA_VERSION = 'test';
    // baseFloat observes its container with a ResizeObserver; happy-dom doesn't
    // ship one, so stand in a no-op.
    if (typeof globalThis.ResizeObserver === 'undefined') {
        globalThis.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        } as never;
    }
});

afterEach(() => {
    while (bootedHosts.length) bootedHosts.pop()!.remove();
});

function bootMuya(markdown: string): Muya {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const muya = new Muya(host, { markdown } as ConstructorParameters<typeof Muya>[1]);
    muya.init();
    bootedHosts.push(muya.domNode);
    return muya;
}

function emitSelectionChange(
    muya: Muya,
    formats: Array<{ type: string }>,
    extra: { isCollapsed?: boolean; isSelectionInSameBlock?: boolean } = {},
): void {
    const first = muya.editor.scrollPage!.firstContentInDescendant()!;
    first.setCursor(0, Math.min(4, first.text.length), true);
    const selection = muya.getSelection();
    if (selection?.kind !== SelectionType.TEXT)
        throw new Error('Expected a text selection');
    muya.eventCenter.emit('selection-change', {
        selection: {
            ...selection,
            context: {
                ...selection.context,
                formats: formats as Token[],
                isCollapsed: extra.isCollapsed ?? false,
                isSelectionInSameBlock: extra.isSelectionInSameBlock ?? true,
            },
        },
        docChanged: false,
    });
}

describe('inlineFormatToolbar self-syncs its highlight on selection-change', () => {
    it('does not open for Find navigation while the editor retains focus', async () => {
        const muya = bootMuya('apple apple\n');
        const toolbar = new InlineFormatToolbar(muya);
        const show = vi.spyOn(toolbar, 'show');
        muya.domNode.focus();
        muya.search('apple', { selectHighlight: true });
        muya.setSearchVisible(false);
        muya.setSearchVisible(true);
        muya.find('next');
        muya.find('previous');
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        expect(show).not.toHaveBeenCalled();
        expect(toolbar.status).toBe(false);
        emitSelectionChange(muya, []);
        expect(show).toHaveBeenCalled();
    });

    it('hides while an external find input owns focus and ignores its retained editor selection', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        emitSelectionChange(muya, []);
        const selection = muya.getSelection();
        const input = document.createElement('input');
        document.body.appendChild(input);
        input.focus();

        expect(toolbar.status).toBe(false);
        muya.eventCenter.emit('selection-change', { selection, docChanged: false });
        expect(toolbar.status).toBe(false);
        input.remove();
    });

    it('lights up bold when a selection-change reports strong while the toolbar is open', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        toolbar.status = true; // the toolbar is open over a selection

        emitSelectionChange(muya, [{ type: 'strong' }]);

        const boldItem = toolbar.container!.querySelector('li.item.strong');
        expect(boldItem).toBeTruthy();
        expect(boldItem!.classList.contains('active')).toBe(true);
    });

    it('drops the highlight when a later selection-change no longer reports the format', () => {
        const muya = bootMuya('**bold** plain\n');
        const toolbar = new InlineFormatToolbar(muya);
        toolbar.status = true;

        emitSelectionChange(muya, [{ type: 'strong' }]);
        expect(toolbar.container!.querySelector('li.item.strong')!.classList.contains('active')).toBe(true);

        emitSelectionChange(muya, []); // selection moved to unformatted text
        expect(toolbar.container!.querySelector('li.item.strong')!.classList.contains('active')).toBe(false);
    });

    it('opens for a noncollapsed text selection', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        toolbar.status = false; // closed

        emitSelectionChange(muya, [{ type: 'strong' }]);

        // The handler bails before the first render, so nothing is drawn.
        expect(toolbar.container!.querySelector('li.item.strong')).toBeTruthy();
    });

    it('ignores collapsed / cross-block selections (single-block tool)', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        toolbar.status = true;

        emitSelectionChange(muya, [{ type: 'strong' }], { isCollapsed: true });
        expect(toolbar.status).toBe(false);

        emitSelectionChange(muya, [{ type: 'strong' }], { isSelectionInSameBlock: false });
        expect(toolbar.status).toBe(false);
    });

    it('reads the live connected heading range after inlineEngine.patch replaces the DOM', () => {
        const headingText = '### PathRequest路径请求处理流程';
        const muya = bootMuya(`${headingText}\n`);
        const toolbar = new InlineFormatToolbar(muya);
        const show = vi.spyOn(toolbar, 'show');
        const zeroRect = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
        const liveRect = { x: 480, y: 320, left: 480, top: 320, right: 600, bottom: 348, width: 120, height: 28, toJSON: () => ({}) } as DOMRect;
        const rectSpy = vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
            return this.startContainer.isConnected && !this.collapsed ? liveRect : zeroRect;
        });

        try {
            const headingContent = muya.editor.scrollPage!.firstContentInDescendant() as Format;
            headingContent.setCursor(4, 15, true);
            expect(show).toHaveBeenCalledTimes(1);
            const reference = show.mock.calls[0][0] as VirtualElement;

            // Simulate Format.clickHandler re-rendering via innerHTML and restoring the same selection offsets.
            headingContent.update();
            headingContent.setCursor(4, 15, false);
            expect(show).toHaveBeenCalledTimes(1);

            const rectAfterPatch = reference.getBoundingClientRect();
            expect(rectAfterPatch.top).toBe(320);
            expect(rectAfterPatch.left).toBe(480);
            expect(rectAfterPatch.width).toBe(120);
            expect(rectAfterPatch.height).toBe(28);
        }
        finally {
            rectSpy.mockRestore();
        }
    });

    it('falls back to the last valid rect when the live selection is momentarily collapsed or detached', () => {
        const headingText = '### PathRequest路径请求处理流程';
        const muya = bootMuya(`${headingText}\n`);
        const toolbar = new InlineFormatToolbar(muya);
        const show = vi.spyOn(toolbar, 'show');
        const zeroRect = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
        const liveRect = { x: 480, y: 320, left: 480, top: 320, right: 600, bottom: 348, width: 120, height: 28, toJSON: () => ({}) } as DOMRect;
        const rectSpy = vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
            return this.startContainer.isConnected && !this.collapsed ? liveRect : zeroRect;
        });

        try {
            const headingContent = muya.editor.scrollPage!.firstContentInDescendant() as Format;
            headingContent.setCursor(4, 15, true);
            expect(show).toHaveBeenCalledTimes(1);
            const reference = show.mock.calls[0][0] as VirtualElement;

            document.getSelection()?.removeAllRanges();
            const fallbackRect = reference.getBoundingClientRect();
            expect(fallbackRect.top).toBe(320);
            expect(fallbackRect.left).toBe(480);
            expect(fallbackRect.width).toBe(120);
            expect(fallbackRect.height).toBe(28);
        }
        finally {
            rectSpy.mockRestore();
        }
    });

    it('does not leave dragging stuck after a right-click mousedown', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);

        muya.domNode.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }));
        emitSelectionChange(muya, [{ type: 'strong' }]);

        expect(toolbar.status).toBe(true);
    });

    it('keeps the toolbar open on an editor click with an active selection, and hides on outside click', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        emitSelectionChange(muya, []);
        expect(toolbar.status).toBe(true);

        const content = muya.editor.scrollPage!.firstContentInDescendant()!.domNode!;
        content.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(toolbar.status).toBe(true);

        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(toolbar.status).toBe(false);
    });

    it('reopens the toolbar when a text drag is cancelled', () => {
        const muya = bootMuya('hello world\n');
        const toolbar = new InlineFormatToolbar(muya);
        const content = muya.editor.scrollPage!.firstContentInDescendant() as Format;
        const rectSpy = vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([
            { left: 10, right: 100, top: 10, bottom: 30, width: 90, height: 20, x: 10, y: 10, toJSON: () => ({}) },
        ] as unknown as DOMRectList);
        const originalElementFromPoint = document.elementFromPoint;
        document.elementFromPoint = () => content.domNode ?? null;

        try {
            content.setCursor(0, 5, true);
            expect(toolbar.status).toBe(true);

            content.domNode!.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 20, clientY: 20, bubbles: true, cancelable: true }));
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 20, bubbles: true, cancelable: true }));
            expect(toolbar.status).toBe(false);

            muya.editor.textDrag!.cancel(true);
            expect(toolbar.status).toBe(true);
        }
        finally {
            rectSpy.mockRestore();
            document.elementFromPoint = originalElementFromPoint;
        }
    });
});
