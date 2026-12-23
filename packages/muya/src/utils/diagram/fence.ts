import type { IDiagramMeta, IDiagramState } from '../../state/types';

export const DIAGRAM_TYPES = [
    'mermaid',
    'plantuml',
    'vega-lite',
    'flowchart',
    'sequence',
    'dot',
    'wavedrom',
    'abc',
    'dbml',
    'd2',
    'nomnoml',
    'echarts',
] as const;

const JSON_DIAGRAM_TYPES = new Set<IDiagramMeta['type']>(['vega-lite', 'wavedrom', 'echarts']);

/**
 * The diagram type a fence language renders as, or null for a code language.
 * @param lang the first word of the fence info string
 */
export function diagramTypeOfLang(lang: string): IDiagramMeta['type'] | null {
    const normalized = lang.trim().toLowerCase();
    if (normalized === 'flow')
        return 'flowchart';
    return DIAGRAM_TYPES.find(type => type === normalized) ?? null;
}

export function diagramMetaLang(type: IDiagramMeta['type']): string {
    return JSON_DIAGRAM_TYPES.has(type) ? 'json' : 'yaml';
}

export function diagramStateOfFence(language: string, text = ''): IDiagramState | null {
    const fenceLanguage = language.trim();
    const type = diagramTypeOfLang(fenceLanguage);
    if (!type)
        return null;
    return {
        name: 'diagram',
        text,
        meta: {
            type,
            lang: diagramMetaLang(type),
            ...(fenceLanguage !== type ? { fenceLanguage } : {}),
        },
    };
}
