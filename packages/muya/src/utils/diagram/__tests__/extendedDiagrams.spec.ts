import { describe, expect, it } from 'vitest';
import { dbmlToMermaidEr } from '../dbml';
import { diagramMetaLang, diagramTypeOfLang } from '../fence';

describe('dbmlToMermaidEr', () => {
    it('converts tables, constraints, inline refs, and standalone refs into Mermaid erDiagram syntax', () => {
        const er = dbmlToMermaidEr(`
            // users table
            Table users {
                id int [pk, increment]
                username varchar [unique, not null, note: 'Login name']
                created_at timestamp
            }

            Table posts {
                id int [pk]
                user_id int [ref: > users.id]
            }

            Ref: posts.user_id > users.id
        `);

        expect(er).toContain('erDiagram');
        expect(er).toContain('users {');
        expect(er).toContain('int id PK');
        expect(er).toContain('varchar username UK "Login name"');
        expect(er).toContain('posts }o--|| users : "user_id_id"');
    });

    it('throws when no Table definitions are present', () => {
        expect(() => dbmlToMermaidEr('not dbml')).toThrow();
    });
});

describe('extended diagram fences', () => {
    it('recognizes all added diagram fence languages and assigns json meta for JSON specs', () => {
        for (const lang of ['dot', 'wavedrom', 'abc', 'dbml', 'd2', 'nomnoml', 'echarts'] as const)
            expect(diagramTypeOfLang(lang)).toBe(lang);

        expect(diagramMetaLang('wavedrom')).toBe('json');
        expect(diagramMetaLang('echarts')).toBe('json');
        expect(diagramMetaLang('dot')).toBe('yaml');
        expect(diagramMetaLang('d2')).toBe('yaml');
    });

    it('matches mixed-case and uppercase diagram fence names', () => {
        expect(diagramTypeOfLang('Mermaid')).toBe('mermaid');
        expect(diagramTypeOfLang('PLANTUML')).toBe('plantuml');
        expect(diagramTypeOfLang('Vega-Lite')).toBe('vega-lite');
        expect(diagramTypeOfLang('ECharts')).toBe('echarts');
    });
});
