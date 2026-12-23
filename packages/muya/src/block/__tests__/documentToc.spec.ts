// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Muya } from '../../muya';

const editors: Muya[] = [];

afterEach(() => {
    editors.splice(0).forEach(editor => editor.destroy());
});

function boot(markdown: string) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const muya = new Muya(host, { markdown, frontMatter: false });
    muya.init({ focus: false });
    editors.push(muya);
    return muya;
}

describe('document table of contents', () => {
    it('projects standalone markers without changing Markdown or history', () => {
        const markdown = '[TOC]\n\nSome [TOC] text\n\n> [TOC]\n\n```txt\n[TOC]\n```\n\n[toc]\n\n## **Heading**\n';
        const muya = boot(markdown);
        const previews = muya.domNode.querySelectorAll('[role="navigation"]');
        expect([...previews].map(preview => preview.textContent)).toEqual(['Heading', 'Heading']);
        expect(muya.getMarkdown()).toBe(markdown);
        expect(muya.getHistory().stack.undo).toEqual([]);
    });

    it('removes and restores the preview with the marker in history', () => {
        const muya = boot('[TOC]\n\n# Example\n');
        const source = muya.editor.scrollPage!.firstContentInDescendant()!;
        muya.transact(() => {
            source.text = 'Text';
            source.update();
        });
        expect(muya.domNode.querySelector('[role="navigation"]')).toBeNull();
        muya.undo();
        expect(muya.domNode.querySelector('[role="navigation"]')?.textContent).toBe('Example');
        expect(muya.getMarkdown()).toBe('[TOC]\n\n# Example\n');
    });

    it('keeps existing controls mounted when a heading is renamed', () => {
        const muya = boot('[TOC]\n\n# First\n\n## Second\n');
        const entry = muya.domNode.querySelector('[role="navigation"] button');
        const heading = muya.editor.scrollPage!.lastContentInDescendant()!;
        muya.transact(() => {
            heading.text = '## Renamed';
            heading.update();
        });
        expect(muya.domNode.querySelector('[role="navigation"] button')).toBe(entry);
        expect(muya.domNode.querySelector('[role="navigation"] button:last-child')?.textContent).toBe('Renamed');
    });

    it('updates heading text when a reference definition is removed', () => {
        const muya = boot('[TOC]\n\n# [Title][ref]\n\n[ref]: example.md\n');
        const preview = muya.domNode.querySelector('[role="navigation"]');
        expect(preview?.textContent).toBe('Title');
        muya.transact(() => {
            muya.editor.scrollPage!.lastChild!.remove();
        });
        expect(preview?.textContent).toBe('[Title][ref]');
    });
});
