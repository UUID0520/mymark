import type { UponSanitizeAttributeHook, UponSanitizeElementHook } from 'dompurify';
import { EXPORT_DOMPURIFY_CONFIG } from '../config';
import { addHook, removeHook } from './dompurify';
import { resolveExportImageSrc } from './fileUrl';
import { sanitize } from './index';

// MathML is removed on export; retain its TeX annotation for accessible and plain-text labels.
const preserveMathSource: UponSanitizeElementHook = (node) => {
    if (!(node instanceof Element) || !node.classList.contains('katex'))
        return;

    const source = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (source != null)
        node.setAttribute('aria-label', source);
};

// Sanitize export HTML after resolving local image sources to absolute file URLs.
export function sanitizeExportHtml(html: string, imageRoot?: string): string {
    // DOMPurify otherwise rejects a Windows drive letter as a URL scheme.
    const resolveImageSrc: UponSanitizeAttributeHook = (node, data) => {
        if (node.nodeName === 'IMG' && data.attrName === 'src')
            data.attrValue = resolveExportImageSrc(data.attrValue, imageRoot);
    };
    // The purifier is shared, so these hooks are attached for this call only.
    addHook('uponSanitizeAttribute', resolveImageSrc);
    addHook('uponSanitizeElement', preserveMathSource);
    try {
        return sanitize(html, EXPORT_DOMPURIFY_CONFIG, false) as string;
    }
    finally {
        removeHook('uponSanitizeElement', preserveMathSource);
        removeHook('uponSanitizeAttribute', resolveImageSrc);
    }
}
