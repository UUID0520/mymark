import type Content from '../block/base/content';
import type Parent from '../block/base/parent';
import type { Labels } from '../inline/model/types';
import type { Muya } from '../muya';
import { parseInline } from '../inline/parser/lexer';
import { tokensToInlineHtml, tokensToPlainText } from '../inline/projection';
import { getUniqueId } from '../utils';
import { generateGithubSlug } from '../utils/slug';

export interface ITocItem {
    content: string;
    contentHtml: string;
    lvl: number;
    slug: string;
    githubSlug: string;
}

interface IHeadingBlock extends Parent {
    meta: { level: number };
}

interface IHeadingProjections {
    optionsKey: string;
    labels: Labels;
    items: WeakMap<Parent, { text: string; item: ITocItem }>;
}

const slugCache = new WeakMap<Parent, string>();
const projectionCache = new WeakMap<Muya, IHeadingProjections>();

function sameReferenceDefinitions(before: Labels, after: Labels): boolean {
    if (before === after)
        return true;
    if (before.size !== after.size)
        return false;
    for (const [label, { href, title }] of after) {
        const previous = before.get(label);
        if (previous?.href !== href || previous?.title !== title)
            return false;
    }
    return true;
}

export function stableSlug(block: Parent): string {
    let slug = slugCache.get(block);
    if (slug == null) {
        slug = getUniqueId();
        slugCache.set(block, slug);
    }
    return slug;
}

export function* getTocEntries(muya: Muya): IterableIterator<{ block: Parent; item: ITocItem }> {
    const { scrollPage } = muya.editor;
    if (!scrollPage)
        return;

    // Headings are tokenized outside a rendered block, so the reference
    // definitions a heading may link to (`[text][ref]`) have to be collected
    // here instead of from the block's own inline renderer.
    const labels = muya.editor.inlineEngine.collectReferenceDefinitions();
    const { cjkEmphasis, superSubScript, footnote, texMathDollars, texMathGfm, texMathSingleBackslash, texMathDoubleBackslash, highlightSyntax, inlineDiff } = muya.options;
    const options = { cjkEmphasis, superSubScript, footnote, texMathDollars, texMathGfm, texMathSingleBackslash, texMathDoubleBackslash, highlightSyntax, inlineDiff };
    const optionsKey = JSON.stringify(options);
    const previous = projectionCache.get(muya);
    const items = previous && previous.optionsKey === optionsKey && sameReferenceDefinitions(previous.labels, labels)
        ? previous.items
        : new WeakMap<Parent, { text: string; item: ITocItem }>();
    projectionCache.set(muya, { items, labels, optionsKey });

    for (const node of scrollPage.children.iterator()) {
        const { blockName } = node;
        if (blockName !== 'atx-heading' && blockName !== 'setext-heading')
            continue;

        const block = node as IHeadingBlock;
        const head = block.children.head as Content | null;
        const text = head?.text ?? '';
        const cached = items.get(block);
        if (cached?.text === text && cached.item.lvl === block.meta.level) {
            yield { block, item: cached.item };
            continue;
        }

        // One token pass feeds both serializations so the outline's shown text
        // and its slug stay in step; `githubSlug` has to match the anchor id the
        // HTML export injects from `heading.textContent`.
        const tokens = parseInline(text, {
            profile: blockName === 'atx-heading' ? 'atx-heading' : 'setext-heading',
            labels,
            options,
        });

        const content = tokensToPlainText(tokens).trim();
        const item: ITocItem = {
            content,
            contentHtml: tokensToInlineHtml(tokens).trim(),
            lvl: block.meta.level,
            slug: stableSlug(block),
            githubSlug: generateGithubSlug(content),
        };
        items.set(block, { text, item });
        yield { block, item };
    }
}

export function getTOC(muya: Muya): ITocItem[] {
    return Array.from(getTocEntries(muya), ({ item }) => ({ ...item }));
}
