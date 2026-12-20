import type Parent from './base/parent';
import type TreeNode from './base/treeNode';

export const MU_DETAILS_FOLDED_CLASS = 'mu-details-folded';

const detailsOpenState = new WeakMap<Parent, boolean>();
const lastSourceOpenState = new WeakMap<Parent, boolean>();
const detailsParents = new WeakSet<Parent>();
const hiddenByDetails = new WeakMap<Parent, WeakSet<TreeNode>>();

export interface IDetailsTagSummary {
    unmatchedClose: number;
    unmatchedOpens: boolean[];
    isPureClose: boolean;
}

function stripComments(html: string): string {
    return html.replace(/<!--[\s\S]*?-->/g, '');
}

function hasOpenAttribute(tag: string): boolean {
    const attrPart = tag.slice('<details'.length, -1).replace(/"[^"]*"|'[^']*'/g, '');
    return /(?:^|\s)open(?:\s*=|\s*$)/i.test(attrPart);
}

/** Counts unmatched `<details>` / `</details>` tags left open across blank lines by CommonMark. */
export function analyzeDetailsTags(html: string): IDetailsTagSummary {
    const stripped = stripComments(html);
    let unmatchedClose = 0;
    const unmatchedOpens: boolean[] = [];

    for (const match of stripped.matchAll(/<\/?details(?=[\s>/])(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
        const token = match[0];
        if (token.startsWith('</')) {
            if (unmatchedOpens.length > 0)
                unmatchedOpens.pop();
            else
                unmatchedClose++;
        }
        else if (!token.endsWith('/>')) {
            unmatchedOpens.push(hasOpenAttribute(token));
        }
    }

    const isPureClose = unmatchedClose > 0
        && unmatchedOpens.length === 0
        && stripped.replace(/<\/details\s*>/gi, '').trim() === '';

    return { unmatchedClose, unmatchedOpens, isPureClose };
}

export function isDetailsOpen(block: Parent): boolean | undefined {
    return detailsOpenState.get(block);
}

export function setDetailsOpen(block: Parent, isOpen: boolean): void {
    detailsOpenState.set(block, isOpen);
    if (block.parent)
        refreshDetailsVisibility(block.parent, true);
}

function syncPreviewOpen(block: Parent, isOpen: boolean): void {
    const previewNode = block.attachments?.head?.domNode;
    const detailsEl = previewNode?.querySelector('details');
    if (!detailsEl)
        return;
    if (detailsEl.open !== isOpen)
        detailsEl.open = isOpen;
}

function blockContainsDetailsTag(block: Parent): boolean {
    if (block.blockName !== 'html-block')
        return false;
    const text = block.firstContentInDescendant()?.text ?? '';
    return /<\/?details(?=[\s>/])/i.test(text);
}

function updateDetailsStackForHtmlBlock(
    block: Parent,
    stack: Array<{ block: Parent; isOpen: boolean }>,
): boolean {
    const raw = block.firstContentInDescendant()?.text ?? '';
    const { unmatchedClose, unmatchedOpens, isPureClose } = analyzeDetailsTags(raw);

    let poppedPaired = false;
    for (let i = 0; i < unmatchedClose; i++) {
        if (stack.length > 0) {
            stack.pop();
            poppedPaired = true;
        }
    }

    const shouldHide = isPureClose && poppedPaired
        ? true
        : stack.some(entry => !entry.isOpen);

    if (unmatchedOpens.length > 0) {
        const sourceOpen = unmatchedOpens[unmatchedOpens.length - 1];
        if (lastSourceOpenState.get(block) !== sourceOpen) {
            lastSourceOpenState.set(block, sourceOpen);
            detailsOpenState.set(block, sourceOpen);
        }
        const currentOpen = detailsOpenState.get(block) ?? sourceOpen;
        syncPreviewOpen(block, currentOpen);

        for (let i = 0; i < unmatchedOpens.length - 1; i++)
            stack.push({ block, isOpen: unmatchedOpens[i] });
        stack.push({ block, isOpen: currentOpen });
    }

    return shouldHide;
}

/** Recompute visibility of sibling blocks spanned by split `<details>` / `</details>` HTML blocks. */
export function refreshDetailsVisibility(parent: Parent, force = false): void {
    const blocks = [...parent.children.iterator()];
    const hasDetails = blocks.some(block => block.isParent() && blockContainsDetailsTag(block));
    if (!force && !hasDetails && !detailsParents.has(parent))
        return;

    const disableHtml = parent.muya.options.disableHtml;
    if (disableHtml || !hasDetails) {
        detailsParents.delete(parent);
        hiddenByDetails.delete(parent);
        for (const block of blocks)
            block.domNode?.classList.remove(MU_DETAILS_FOLDED_CLASS);
        return;
    }

    const stack: Array<{ block: Parent; isOpen: boolean }> = [];
    const hidden = new WeakSet<TreeNode>();
    let hasHidden = false;

    for (const block of blocks) {
        const shouldHide = block.isParent() && block.blockName === 'html-block'
            ? updateDetailsStackForHtmlBlock(block, stack)
            : stack.some(entry => !entry.isOpen);

        if (shouldHide) {
            hidden.add(block);
            hasHidden = true;
        }
        block.domNode?.classList.toggle(MU_DETAILS_FOLDED_CLASS, shouldHide);
    }

    detailsParents.add(parent);
    if (hasHidden)
        hiddenByDetails.set(parent, hidden);
    else
        hiddenByDetails.delete(parent);
}

export function isHiddenByDetailsFold(block: TreeNode): boolean {
    let target = block;
    while (target.parent && !target.isScrollPage) {
        if (hiddenByDetails.get(target.parent)?.has(target))
            return true;
        target = target.parent;
    }
    return false;
}

/** Open any closed split `<details>` containers enclosing `block` (e.g. for search/cursor reveal). */
export function revealDetailsForBlock(block: TreeNode): void {
    if (!isHiddenByDetailsFold(block))
        return;

    let target = block;
    while (target.parent && !target.isScrollPage) {
        const parent = target.parent;
        if (hiddenByDetails.get(parent)?.has(target)) {
            const siblings = [...parent.children.iterator()];
            const stack: Parent[] = [];
            for (const sibling of siblings) {
                if (sibling === target)
                    break;
                if (sibling.isParent() && sibling.blockName === 'html-block') {
                    const raw = sibling.firstContentInDescendant()?.text ?? '';
                    const { unmatchedClose, unmatchedOpens } = analyzeDetailsTags(raw);
                    for (let i = 0; i < unmatchedClose; i++)
                        stack.pop();
                    for (let i = 0; i < unmatchedOpens.length; i++)
                        stack.push(sibling);
                }
            }
            for (const opener of stack) {
                if (detailsOpenState.get(opener) === false)
                    detailsOpenState.set(opener, true);
            }
            refreshDetailsVisibility(parent, true);
        }
        target = parent;
    }
}
