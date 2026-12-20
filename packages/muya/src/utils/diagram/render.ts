import { dbmlToMermaidEr } from './dbml';
import loadRenderer from './index';
import { renderMermaid } from './mermaid';

const RAPHAEL_DESC = /^Created with Rapha/;
let waveDromCount = 0;
let vizInstancePromise: Promise<import('@viz-js/viz').Viz> | null = null;
let d2InstancePromise: Promise<import('@terrastruct/d2').D2> | null = null;

// Supply a viewBox for fixed-size SVGs so responsive sizing scales instead of clips.
// Return false until dimensions are available.
function sizeSvg(svg: Element): boolean {
    if (svg.getAttribute('viewBox'))
        return true;
    const width = Number.parseFloat(svg.getAttribute('width') ?? '');
    const height = Number.parseFloat(svg.getAttribute('height') ?? '');
    if (width > 0 && height > 0) {
        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        return true;
    }
    return false;
}

function accessibleName(media: Element, fallback: string): string {
    if (media.tagName.toLowerCase() !== 'svg')
        return fallback;

    const explicit = media.getAttribute('aria-label');
    if (explicit)
        return explicit;

    let title = '';
    let desc = '';
    for (const child of Array.from(media.children)) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'title' && !title)
            title = (child.textContent ?? '').trim();
        else if (tag === 'desc' && !desc)
            desc = (child.textContent ?? '').trim();
    }
    // flowchart.js draws through Raphael, which stamps its own <desc> on every diagram.
    if (RAPHAEL_DESC.test(desc))
        desc = '';

    return [title, desc].filter(Boolean).join('. ') || fallback;
}

function applyFinalizations(target: HTMLElement, fallback: string): boolean {
    const media = target.querySelector('svg, img');
    if (!media)
        return false;
    if (media.tagName.toLowerCase() === 'svg' && !sizeSvg(media))
        return false;

    target.setAttribute('role', 'img');
    target.setAttribute('aria-label', accessibleName(media, fallback));

    return true;
}

// drawSVG may finish after fonts load. Observe until the SVG and dimensions arrive.
export function finalizeRenderedDiagram(target: HTMLElement, fallbackLabel: string): () => void {
    if (applyFinalizations(target, fallbackLabel))
        return () => {};

    const observer = new MutationObserver(() => {
        if (applyFinalizations(target, fallbackLabel))
            observer.disconnect();
    });
    observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['width', 'height'],
    });
    // Safety net so the observer can't leak if the diagram never renders.
    const timer = setTimeout(() => observer.disconnect(), 5000);

    // The render owner must cancel observation when its target is replaced.
    return () => {
        clearTimeout(timer);
        observer.disconnect();
    };
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;

// Export-only options must not become defaults for subsequent previews.
export function withMermaidInit(code: string, config: Record<string, unknown>): string {
    const directive = `%%{init: ${JSON.stringify(config)}}%%`;
    const frontmatter = FRONTMATTER.exec(code)?.[0] ?? '';
    const body = code.slice(frontmatter.length);

    return body.startsWith(directive)
        ? code
        : `${frontmatter}${directive}\n${body}`;
}

export interface IRenderOptions {
    type: string;
    code: string;
    target: HTMLElement;
    vegaTheme: string;
    mermaidTheme: string;
    plantumlServer: string;
    sequenceTheme: 'hand' | 'simple';
}

export interface IExportRenderOptions extends IRenderOptions {
    // Disable foreignObject labels for rasterization: Chromium drops them in SVG images.
    htmlLabels: boolean;
}

export async function renderDiagramForExport({
    htmlLabels,
    ...options
}: IExportRenderOptions): Promise<void> {
    const code = options.type === 'mermaid' && !htmlLabels
        ? withMermaidInit(options.code, { htmlLabels: false })
        : options.code;

    await renderDiagram({ ...options, code });
}

async function renderExtendedDiagram(type: string, code: string, target: HTMLElement): Promise<void> {
    const render = await loadRenderer(type);
    switch (type) {
        case 'dot': {
            if (!vizInstancePromise)
                vizInstancePromise = render.instance();
            const viz = await vizInstancePromise!;
            target.replaceChildren(viz.renderSVGElement(code));
            break;
        }
        case 'wavedrom': {
            const onml = render.renderAny(++waveDromCount, JSON.parse(code), render.waveSkin);
            target.innerHTML = render.onml.stringify(onml);
            break;
        }
        case 'abc': {
            target.innerHTML = '';
            render.renderAbc(target, code, { responsive: 'resize' });
            if (!target.querySelector('svg'))
                throw new Error('Unable to render ABC music notation.');
            break;
        }
        case 'nomnoml': {
            target.innerHTML = render.renderSvg(code);
            break;
        }
        case 'echarts': {
            const spec = JSON.parse(code);
            const measured = Math.round(target.clientWidth || target.parentElement?.clientWidth || 680);
            const width = Math.min(960, Math.max(320, measured));
            const chart = render.init(null, undefined, { renderer: 'svg', ssr: true, width, height: 320 });
            try {
                chart.setOption({ ...spec, animation: false });
                target.innerHTML = chart.renderToSVGString();
            }
            finally {
                chart.dispose();
            }
            break;
        }
        case 'd2': {
            const D2Ctor = render as typeof import('@terrastruct/d2').D2;
            if (!d2InstancePromise)
                d2InstancePromise = Promise.resolve().then(() => new D2Ctor());
            const d2 = await d2InstancePromise!;
            const compiled = await d2.compile(code, { pad: 24 });
            target.innerHTML = await d2.render(compiled.diagram, {
                ...compiled.renderOptions,
                noXMLTag: true,
                pad: 24,
            });
            break;
        }
        default:
            throw new Error(`Unknown diagram name ${type}`);
    }
}

export async function renderDiagram({
    type,
    code,
    target,
    vegaTheme,
    mermaidTheme,
    plantumlServer,
    sequenceTheme,
}: IRenderOptions) {
    if (type === 'mermaid') {
        await renderMermaid({ code, target, theme: mermaidTheme });
        return;
    }

    if (type === 'dbml') {
        await renderMermaid({ code: dbmlToMermaidEr(code), target, theme: mermaidTheme });
        return;
    }

    if (type === 'dot' || type === 'wavedrom' || type === 'abc' || type === 'nomnoml' || type === 'echarts' || type === 'd2') {
        await renderExtendedDiagram(type, code, target);
        return;
    }

    const render = await loadRenderer(type);
    const options = type === 'vega-lite'
        ? { actions: false, tooltip: false, renderer: 'svg', theme: vegaTheme, ast: true }
        : type === 'sequence'
            ? { theme: sequenceTheme }
            : {};

    if (type === 'plantuml') {
        const diagram = render.parse(code, plantumlServer);
        target.innerHTML = '';
        diagram.insertImgElement(target);
    }
    else if (type === 'vega-lite') {
        await render(target, JSON.parse(code), options);
    }
    else if (type === 'flowchart' || type === 'sequence') {
        const diagram = render.parse(code);
        target.innerHTML = '';
        diagram.drawSVG(target, options);
    }
}
