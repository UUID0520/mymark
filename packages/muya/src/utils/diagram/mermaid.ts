import type { Mermaid, MermaidConfig } from 'mermaid';
import loadRenderer from './index';
import { adaptDarkMermaidSvg } from './mermaidDarkContrast';

let renderCount = 0;
let renderQueue: Promise<void> = Promise.resolve();
let zenumlReady: Promise<void> | null = null;

const ZENUM_DIRECTIVE = /^\s*(?:%%\{[\s\S]*?\}%%\s*)*(?:---\r?\n[\s\S]*?\r?\n---\s*)?zenuml\b/i;

function isZenumlDiagram(code: string | undefined, target: HTMLElement): boolean {
    const source = code ?? target.textContent ?? '';
    return ZENUM_DIRECTIVE.test(source);
}

async function ensureZenumlRegistered(mermaid: Mermaid): Promise<void> {
    if (typeof mermaid.registerExternalDiagrams !== 'function')
        return;
    if (!zenumlReady) {
        zenumlReady = loadRenderer('mermaid-zenuml')
            .then(zenuml => mermaid.registerExternalDiagrams([zenuml]))
            .catch((err) => {
                zenumlReady = null;
                throw err;
            });
    }
    await zenumlReady;
}

interface IMermaidRenderOptions {
    target: HTMLElement;
    theme: string;
    code?: string;
}

// Each diagram owns the shared configuration until rendering and binding finish.
// Omit code to preserve Mermaid.run's HTML/entity handling for export nodes.
export function renderMermaid({ target, theme, code }: IMermaidRenderOptions): Promise<void> {
    const result = renderQueue.then(async () => {
        const mermaid: Mermaid = await loadRenderer('mermaid');
        if (isZenumlDiagram(code, target))
            await ensureZenumlRegistered(mermaid);

        mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            // Muya accepts theme strings; Mermaid falls back for unrecognized names.
            theme: theme as MermaidConfig['theme'],
        });

        const sourceCode = code ?? target.textContent ?? undefined;
        if (code === undefined) {
            await mermaid.run({ nodes: [target] });
            adaptDarkMermaidSvg(target, theme, sourceCode);
            return;
        }

        await mermaid.parse(code);
        // Same-millisecond previews must not share Mermaid's document-wide SVG IDs (#5023).
        const { svg, bindFunctions } = await mermaid.render(
            `mu-mermaid-${++renderCount}`,
            code,
            target,
        );
        target.innerHTML = svg;
        adaptDarkMermaidSvg(target, theme, sourceCode);
        bindFunctions?.(target);
    });
    renderQueue = result.catch(() => {});
    return result;
}
