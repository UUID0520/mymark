import type { Muya } from '../../../muya';
import type { IDiagramState, TState } from '../../../state/types';
import type { IPreviewDiagramPayload } from '../../../ui/previewToolBar';
import { fromEvent } from 'rxjs';
import { CLASS_NAMES, PREVIEW_DOMPURIFY_CONFIG } from '../../../config';
import { sanitize } from '../../../utils';
import { finalizeRenderedDiagram, renderDiagram } from '../../../utils/diagram/render';
import logger from '../../../utils/logger';
import Parent from '../../base/parent';
import { ScrollPage } from '../../scrollPage';

const debug = logger('diagramPreview:');

export interface IDiagramContextMenuPayload {
    event: MouseEvent;
    type: string;
    code: string;
    preview: HTMLElement;
    label: string | null;
    rendered: boolean;
    view: () => void;
    edit: () => void;
    remove: () => void;
    insertParagraph: (location: 'before' | 'after') => void;
}

class DiagramPreview extends Parent {
    private _code: string;
    private _type: string;
    private _rendered = false;
    private _cancelFinalize: (() => void) | null = null;
    static override blockName = 'diagram-preview';

    static create(muya: Muya, state: IDiagramState) {
        const diagramPreview = new DiagramPreview(muya, state);

        return diagramPreview;
    }

    override get path() {
        debug.warn('You can never call `get path` in diagramPreview');
        return [];
    }

    constructor(muya: Muya, { text, meta }: IDiagramState) {
        super(muya);
        this.tagName = 'div';
        this._code = text;
        this._type = meta.type;
        this.classList = ['mu-diagram-preview'];
        this.attributes = {
            spellcheck: 'false',
            contenteditable: 'false',
        };
        this.createDomNode();
        this._attachDOMEvents();
        this.update();
    }

    override getState(): TState {
        debug.warn('You can never call `getState` in diagramPreview');
        return {} as TState;
    }

    private _attachDOMEvents() {
        const clickObservable = fromEvent(this.domNode!, 'click');
        clickObservable.subscribe(this.clickHandler.bind(this));
        const mousedownObservable = fromEvent(this.domNode!, 'mousedown');
        mousedownObservable.subscribe(this._mousedownHandler.bind(this));
        const contextmenuObservable = fromEvent(this.domNode!, 'contextmenu');
        contextmenuObservable.subscribe(this.contextMenuHandler.bind(this));
    }

    private _mousedownHandler(event: Event) {
        // Prevent contenteditable hit-testing from moving the caret into the hidden source block on diagram clicks.
        if (event instanceof MouseEvent && event.button === 0 && this._rendered)
            event.preventDefault();
    }

    private _emitPreviewDiagram() {
        if (!this._rendered)
            return;

        this.muya.eventCenter.emit('preview-diagram', {
            type: this._type,
            code: this._code,
            preview: this.domNode!,
            label: this.domNode!.getAttribute('aria-label'),
        } satisfies IPreviewDiagramPayload);
    }

    clickHandler(event: Event) {
        event.preventDefault();
        event.stopPropagation();

        this._emitPreviewDiagram();
    }

    contextMenuHandler(event: Event) {
        if (this.muya.isReadOnly || !(event instanceof MouseEvent))
            return;

        this.muya.eventCenter.emit('diagram-context-menu', {
            event,
            type: this._type,
            code: this._code,
            preview: this.domNode!,
            label: this.domNode!.getAttribute('aria-label'),
            rendered: this._rendered,
            view: () => this._viewDiagram(),
            edit: () => this._editDiagram(),
            remove: () => this._removeDiagram(),
            insertParagraph: location => this._insertParagraph(location),
        } satisfies IDiagramContextMenuPayload);
    }

    private _viewDiagram() {
        if (!this.domNode?.isConnected)
            return;
        this._emitPreviewDiagram();
    }

    private _editDiagram() {
        if (this.muya.isReadOnly || !this.parent || !this.domNode?.isConnected)
            return;
        const cursorBlock = this.parent.firstContentInDescendant();
        cursorBlock?.setCursor(0, 0);
    }

    private _removeDiagram() {
        const diagramBlock = this.parent;
        if (this.muya.isReadOnly || !this.muya.canMutate || !diagramBlock?.parent || !this.domNode?.isConnected)
            return;
        this.muya.transact(() => {
            const newBlock = ScrollPage.loadBlock('paragraph').create(this.muya, {
                name: 'paragraph',
                text: '',
            });
            diagramBlock.replaceWith(newBlock);
            newBlock.firstContentInDescendant()?.setCursor(0, 0);
        });
    }

    private _insertParagraph(location: 'before' | 'after') {
        const diagramBlock = this.parent;
        const container = diagramBlock?.parent;
        if (this.muya.isReadOnly || !this.muya.canMutate || !diagramBlock || !container || !this.domNode?.isConnected)
            return;
        this.muya.transact(() => {
            const newBlock = ScrollPage.loadBlock('paragraph').create(this.muya, {
                name: 'paragraph',
                text: '',
            });
            if (location === 'before')
                container.insertBefore(newBlock, diagramBlock);
            else
                container.insertAfter(newBlock, diagramBlock);
            newBlock.lastContentInDescendant()?.setCursor(0, 0, true);
        });
    }

    async update(code = this._code) {
        const { i18n } = this.muya;
        this._rendered = false;
        if (this._code !== code)
            this._code = code;

        // A previous render may still be waiting for its `<svg>`; it must not
        // describe whatever this one puts in its place.
        this._cancelFinalize?.();
        this._cancelFinalize = null;
        this.domNode!.removeAttribute('role');
        this.domNode!.removeAttribute('aria-label');

        if (code) {
            this.domNode!.innerHTML = i18n.t('Loading...');
            const { mermaidTheme, vegaTheme, plantumlServer, sequenceTheme } = this.muya.options;
            const { _type: type } = this;

            try {
                await renderDiagram({
                    target: this.domNode!,
                    code,
                    type,
                    mermaidTheme,
                    vegaTheme,
                    plantumlServer,
                    sequenceTheme,
                });
                this._rendered = true;
                this._cancelFinalize = finalizeRenderedDiagram(this.domNode!, i18n.t('Diagram'));
            }
            catch (error) {
                const detail
                    = error instanceof Error ? error.message : String(error);
                debug.error(`render ${type} diagram failed: ${detail}`);
                this.domNode!.innerHTML = `<div class="mu-diagram-error">&lt; ${i18n.t(
                    'Invalid Diagram Code',
                )} &gt;<div class="mu-diagram-error-detail">${sanitize(
                    detail,
                    PREVIEW_DOMPURIFY_CONFIG,
                    true,
                )}</div></div>`;
            }
        }
        else {
            this.domNode!.innerHTML = `<div class="${CLASS_NAMES.MU_EMPTY}">&lt; ${i18n.t(
                'Empty Diagram',
            )} &gt;</div>`;
        }
    }
}

export default DiagramPreview;
