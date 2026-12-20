import type Parent from './base/parent';
import type TreeNode from './base/treeNode';

export type THtmlWrapperAlign = 'left' | 'center' | 'right' | 'justify';

export const MU_HTML_WRAPPER_MARKER_CLASS = 'mu-html-wrapper-marker';

const ALIGN_CLASSES: Record<THtmlWrapperAlign, string> = {
    left: 'mu-html-align-left',
    center: 'mu-html-align-center',
    right: 'mu-html-align-right',
    justify: 'mu-html-align-justify',
};

export const ALL_HTML_ALIGN_CLASSES = Object.values(ALIGN_CLASSES);

const wrapperParents = new WeakSet<Parent>();

const PURE_OPEN_RE = /^<(div|center)(?=[\s>])((?:"[^"]*"|'[^']*'|[^'">])*)>$/i;
const PURE_CLOSE_RE = /^<\/(div|center)\s*>$/i;
const ALIGN_ATTR_RE = /(?:^|\s)align\s*=\s*(?:"(left|center|right|justify)"|'(left|center|right|justify)'|(left|center|right|justify))(?=[\s>]|$)/i;
const STYLE_ALIGN_RE = /text-align\s*:\s*(left|center|right|justify)\b/i;
const STYLE_ATTR_RE = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

function stripComments(html: string): string {
    return html.replace(/<!--[\s\S]*?-->/g, '').trim();
}

export function extractWrapperAlign(tag: string, attrs: string): THtmlWrapperAlign | null {
    if (tag === 'center')
        return 'center';

    const alignMatch = ALIGN_ATTR_RE.exec(attrs);
    if (alignMatch)
        return (alignMatch[1] ?? alignMatch[2] ?? alignMatch[3]).toLowerCase() as THtmlWrapperAlign;

    const styleMatch = STYLE_ATTR_RE.exec(attrs);
    const styleValue = styleMatch?.[1] ?? styleMatch?.[2] ?? '';
    const styleAlignMatch = STYLE_ALIGN_RE.exec(styleValue);
    if (styleAlignMatch)
        return styleAlignMatch[1].toLowerCase() as THtmlWrapperAlign;

    return null;
}

export interface IParsedWrapperTag {
    kind: 'open' | 'close';
    tag: 'div' | 'center';
    align: THtmlWrapperAlign | null;
}

export function parsePureWrapperHtmlBlock(html: string): IParsedWrapperTag | null {
    const cleaned = stripComments(html);
    const openMatch = PURE_OPEN_RE.exec(cleaned);
    if (openMatch) {
        const tag = openMatch[1].toLowerCase() as 'div' | 'center';
        return { kind: 'open', tag, align: extractWrapperAlign(tag, openMatch[2]) };
    }

    const closeMatch = PURE_CLOSE_RE.exec(cleaned);
    if (closeMatch) {
        return { kind: 'close', tag: closeMatch[1].toLowerCase() as 'div' | 'center', align: null };
    }

    return null;
}

function clearWrapperClasses(node: TreeNode): void {
    node.domNode?.classList.remove(MU_HTML_WRAPPER_MARKER_CLASS, ...ALL_HTML_ALIGN_CLASSES);
}

/**
 * Pairs standalone `<div>`/`<center>` opening and closing HTML blocks split across
 * blank lines by CommonMark, hiding the empty marker figures and propagating alignment.
 */
export function refreshHtmlWrappers(parent: Parent): void {
    const blocks = [...parent.children.iterator()];
    const hasCandidate = blocks.some((block) => {
        if (!block.isParent() || block.blockName !== 'html-block')
            return false;
        return parsePureWrapperHtmlBlock(block.firstContentInDescendant()?.text ?? '') !== null;
    });

    if (!hasCandidate && !wrapperParents.has(parent))
        return;

    if (parent.muya.options.disableHtml || !hasCandidate) {
        wrapperParents.delete(parent);
        for (const block of blocks)
            clearWrapperClasses(block);
        return;
    }

    const openStacks: Record<'div' | 'center', Array<{ index: number; align: THtmlWrapperAlign | null }>> = {
        div: [],
        center: [],
    };
    const pairedMarkers = new Set<number>();
    const ranges: Array<{ start: number; end: number; align: THtmlWrapperAlign }> = [];

    blocks.forEach((block, index) => {
        if (!block.isParent() || block.blockName !== 'html-block')
            return;
        const parsed = parsePureWrapperHtmlBlock(block.firstContentInDescendant()?.text ?? '');
        if (!parsed)
            return;

        if (parsed.kind === 'open') {
            openStacks[parsed.tag].push({ index, align: parsed.align });
            return;
        }

        const opener = openStacks[parsed.tag].pop();
        if (!opener)
            return;

        pairedMarkers.add(opener.index);
        pairedMarkers.add(index);
        if (opener.align)
            ranges.push({ start: opener.index + 1, end: index - 1, align: opener.align });
    });

    // Apply outermost-to-innermost so inner wrappers override outer alignment.
    ranges.sort((a, b) => a.start - b.start);
    const blockAlign: Array<THtmlWrapperAlign | null> = Array.from<THtmlWrapperAlign | null>({ length: blocks.length }).fill(null);
    for (const range of ranges) {
        for (let i = range.start; i <= range.end; i++)
            blockAlign[i] = range.align;
    }

    blocks.forEach((block, index) => {
        const isMarker = pairedMarkers.has(index);
        const align = blockAlign[index];
        block.domNode?.classList.toggle(MU_HTML_WRAPPER_MARKER_CLASS, isMarker);
        for (const [key, cls] of Object.entries(ALIGN_CLASSES))
            block.domNode?.classList.toggle(cls, !isMarker && align === key);
    });

    wrapperParents.add(parent);
}
