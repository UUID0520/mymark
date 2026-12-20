const rendererCache = new Map();
async function loadRenderer(name: string) {
    if (!rendererCache.has(name)) {
        let m;
        switch (name) {
            case 'plantuml':
                m = await import('./plantuml');
                rendererCache.set(name, m.default);
                break;

            case 'mermaid':
                m = await import('mermaid');
                rendererCache.set(name, m.default);
                break;

            case 'mermaid-zenuml':
                m = await import('@mermaid-js/mermaid-zenuml');
                rendererCache.set(name, m.default);
                break;

            case 'vega-lite':
                m = await import('vega-embed');
                rendererCache.set(name, m.default);
                break;

            case 'flowchart':
                m = await import('flowchart.js');
                rendererCache.set(name, m.default);
                break;

            case 'sequence':
                m = await import('./sequence');
                rendererCache.set(name, m.default);
                break;

            case 'dot':
                m = await import('@viz-js/viz');
                rendererCache.set(name, m);
                break;

            case 'wavedrom':
                m = await import('wavedrom');
                rendererCache.set(name, m.default ?? m);
                break;

            case 'abc':
                m = await import('abcjs');
                rendererCache.set(name, m.default ?? m);
                break;

            case 'nomnoml':
                m = await import('nomnoml');
                rendererCache.set(name, m.default ?? m);
                break;

            case 'echarts':
                m = await import('echarts');
                rendererCache.set(name, m);
                break;

            case 'd2':
                m = await import('@terrastruct/d2');
                rendererCache.set(name, m.D2);
                break;

            default:
                throw new Error(`Unknown diagram name ${name}`);
        }
    }

    return rendererCache.get(name);
}

export default loadRenderer;
