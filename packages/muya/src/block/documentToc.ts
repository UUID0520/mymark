import type { Muya } from '../muya';
import type { ITocItem } from '../state/getTOC';
import type Parent from './base/parent';
import { getTocEntries } from '../state/getTOC';
import { atxHeadingPrefixLength } from '../state/headings';
import { revealBlock } from './folding';

export const DOCUMENT_TOC_SOURCE_CLASS = 'mu-document-toc-source';
export const DOCUMENT_TOC_MARKER = /^ {0,3}\[toc\][ \t]*$/i;

interface IEntry {
    block: Parent;
    item: ITocItem;
}

/** Preview nodes sit outside the paragraph's editable leaf and serialized block tree. */
export class DocumentToc {
    private readonly _previews = new Map<HTMLElement, HTMLElement>();
    private _entries: IEntry[] = [];

    constructor(private readonly _muya: Muya, private readonly _root: HTMLElement) {}

    refresh(): void {
        const sources = this._root.querySelectorAll<HTMLElement>(`:scope > p > .${DOCUMENT_TOC_SOURCE_CLASS}`);
        const entries = sources.length ? [...getTocEntries(this._muya)].filter(({ item }) => item.content !== '') : [];
        const current = new Set(entries.length ? sources : []);
        for (const [source, preview] of this._previews) {
            if (!current.has(source)) {
                preview.remove();
                this._previews.delete(source);
            }
        }

        const previous = this._entries;
        const sameOrder = entries.length === previous.length
            && entries.every(({ block }, index) => previous[index].block === block);
        this._entries = entries;
        for (const source of current) {
            const existing = this._previews.get(source);
            if (existing && sameOrder) {
                entries.forEach(({ item }, index) => {
                    if (item.content === previous[index].item.content && item.lvl === previous[index].item.lvl)
                        return;
                    const entry = existing.children[index] as HTMLElement;
                    entry.textContent = item.content;
                    entry.style.setProperty('--toc-depth', String(item.lvl - 1));
                });
                continue;
            }
            let preview = existing;
            if (!preview) {
                preview = this._root.ownerDocument.createElement('span');
                preview.className = 'mu-document-toc';
                preview.contentEditable = 'false';
                preview.setAttribute('role', 'navigation');
                preview.setAttribute('aria-label', this._muya.i18n.t('Table of contents'));
                preview.addEventListener('keydown', (event) => {
                    // Let the button activate before the editor's cross-block key handlers.
                    if (event.key === 'Enter' || event.key === ' ')
                        event.stopPropagation();
                });
                source.before(preview);
                this._previews.set(source, preview);
            }
            this._render(preview, entries);
        }
    }

    private _render(preview: HTMLElement, entries: IEntry[]): void {
        const document = preview.ownerDocument;
        const list = document.createDocumentFragment();
        for (const { block, item } of entries) {
            const entry = document.createElement('button');
            entry.type = 'button';
            entry.className = 'mu-document-toc-entry';
            entry.style.setProperty('--toc-depth', String(item.lvl - 1));
            entry.textContent = item.content;
            entry.addEventListener('click', () => this._navigate(block));
            list.append(entry);
        }
        preview.textContent = '';
        preview.append(list);
    }

    private _navigate(heading: Parent): void {
        const { domNode } = heading;
        if (!domNode || !this._root.contains(domNode))
            return;
        revealBlock(heading);
        if (!this._muya.isReadOnly) {
            const content = heading.firstContentInDescendant();
            if (content) {
                const offset = heading.blockName === 'atx-heading' ? atxHeadingPrefixLength(content.text) : 0;
                content.setCursor(offset, offset, true);
            }
        }
        domNode.scrollIntoView({ block: 'start', inline: 'nearest' });
    }
}
