// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
    adaptDarkMermaidSvg,
    darkenLightFillForDarkMode,
    isDarkMermaidTheme,
    resolveEffectiveMermaidTheme,
} from '../mermaidDarkContrast';

afterEach(() => {
    document.body.replaceChildren();
});

function mountSvg(innerHtml: string): HTMLElement {
    const target = document.createElement('div');
    target.innerHTML = `<svg>${innerHtml}</svg>`;
    document.body.append(target);
    return target;
}

describe('mermaidDarkContrast helpers', () => {
    it('identifies dark Mermaid theme variants', () => {
        expect(isDarkMermaidTheme('dark')).toBe(true);
        expect(isDarkMermaidTheme('neo-dark')).toBe(true);
        expect(isDarkMermaidTheme('redux-dark')).toBe(true);
        expect(isDarkMermaidTheme('redux-dark-color')).toBe(true);
        expect(isDarkMermaidTheme('default')).toBe(false);
        expect(isDarkMermaidTheme('forest')).toBe(false);
        expect(isDarkMermaidTheme('neutral')).toBe(false);
    });

    it('darkens light colors across rgb, rgba, CSS4 rgb, hex, hsl, and named formats', () => {
        expect(darkenLightFillForDarkMode('rgb(255, 240, 230)')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('rgba(230, 245, 255, 0.8)')).toMatch(/^rgba\(\d+, \d+, \d+, 0\.8\)$/);
        expect(darkenLightFillForDarkMode('rgb(235 255 240 / 0.9)')).toMatch(/^rgba\(\d+, \d+, \d+, 0\.9\)$/);
        expect(darkenLightFillForDarkMode('#fff')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('#fffce6')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('#fff0f5cc')).toMatch(/^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
        expect(darkenLightFillForDarkMode('hsl(40, 100%, 95%)')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('lightyellow')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('aliceblue')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
        expect(darkenLightFillForDarkMode('white')).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    });

    it('leaves already dark, low-alpha, and non-color fills unchanged', () => {
        expect(darkenLightFillForDarkMode('rgb(30, 40, 50)')).toBeNull();
        expect(darkenLightFillForDarkMode('rgba(255, 240, 230, 0.15)')).toBeNull();
        expect(darkenLightFillForDarkMode('none')).toBeNull();
        expect(darkenLightFillForDarkMode('transparent')).toBeNull();
        expect(darkenLightFillForDarkMode('url(#grad)')).toBeNull();
    });

    it('resolves explicit theme and custom config from frontmatter and init directives', () => {
        expect(resolveEffectiveMermaidTheme('dark', 'sequenceDiagram\nA->>B: hi')).toEqual({
            theme: 'dark',
            hasCustomThemeConfig: false,
        });
        expect(
            resolveEffectiveMermaidTheme('dark', '%%{init: {"theme": "default"}}%%\nsequenceDiagram\nA->>B: hi'),
        ).toEqual({
            theme: 'default',
            hasCustomThemeConfig: false,
        });
        expect(
            resolveEffectiveMermaidTheme(
                'dark',
                '---\nconfig:\n  theme: default\n---\nsequenceDiagram\nA->>B: hi',
            ),
        ).toEqual({
            theme: 'default',
            hasCustomThemeConfig: false,
        });
        expect(
            resolveEffectiveMermaidTheme(
                'dark',
                '%%{init: {"themeVariables": {"signalTextColor": "#111"}}}%%\nsequenceDiagram\nA->>B: hi',
            ),
        ).toEqual({
            theme: 'dark',
            hasCustomThemeConfig: true,
        });
    });
});

describe('adaptDarkMermaidSvg', () => {
    it('darkens pastel sequence rect fills distinctly and boosts dark-theme text and lines', () => {
        const pastelFills = [
            'rgb(255, 240, 230)',
            'rgb(230, 245, 255)',
            'rgb(235, 255, 240)',
            'rgb(255, 252, 230)',
            'rgb(255, 240, 245)',
        ];
        const target = mountSvg(`
            ${pastelFills.map(fill => `<rect class="rect" fill="${fill}"></rect>`).join('')}
            <text class="messageText">msg</text>
            <text class="loopText"><tspan>loop</tspan></text>
            <text class="labelText"><tspan>alt</tspan></text>
            <text class="actor"><tspan>Service</tspan></text>
            <text class="noteText"><tspan>note</tspan></text>
            <line class="messageLine0"></line>
            <line class="loopLine"></line>
            <line class="actor-line"></line>
            <marker id="mermaid-arrowhead"><path d="M0,0 L10,5 L0,10"></path></marker>
        `);

        adaptDarkMermaidSvg(target, 'dark', 'sequenceDiagram\nA->>B: msg');

        const rects = Array.from(target.querySelectorAll('rect.rect'));
        const adjustedFills = rects.map(rect => rect.getAttribute('fill'));
        expect(new Set(adjustedFills).size).toBe(pastelFills.length);
        for (const [index, fill] of adjustedFills.entries()) {
            expect(fill).not.toBe(pastelFills[index]);
            expect(rects[index].getAttribute('stroke')).toBe('rgba(255, 255, 255, 0.14)');
            expect(rects[index].getAttribute('stroke-width')).toBe('1');
        }

        expect(target.querySelector<SVGElement>('.messageText')!.style.fill).toBe('rgb(230, 237, 243)');
        expect(target.querySelector<SVGElement>('.loopText > tspan')!.style.fill).toBe('rgb(230, 237, 243)');
        expect(target.querySelector<SVGElement>('.labelText > tspan')!.style.fill).toBe('rgb(240, 246, 252)');
        expect(target.querySelector<SVGElement>('text.actor > tspan')!.style.fill).toBe('rgb(240, 246, 252)');
        expect(target.querySelector<SVGElement>('.noteText > tspan')!.style.fill).toBe('rgb(240, 246, 252)');
        expect(target.querySelector<SVGElement>('.messageLine0')!.style.stroke).toBe('rgb(203, 213, 225)');
        expect(target.querySelector<SVGElement>('.loopLine')!.style.stroke).toBe('rgb(148, 163, 184)');
        expect(target.querySelector<SVGElement>('.actor-line')!.style.stroke).toBe('rgb(139, 148, 158)');
        const arrowheadPath = target.querySelector<SVGElement>('marker path')!;
        expect(arrowheadPath.style.stroke).toBe('rgb(203, 213, 225)');
        expect(arrowheadPath.style.fill).toBe('rgb(203, 213, 225)');
    });

    it('darkens bright rect fills on neo-dark/redux-dark without forcing text inline styles', () => {
        for (const theme of ['neo-dark', 'redux-dark']) {
            const target = mountSvg(
                '<rect class="rect" fill="rgb(255, 240, 230)"></rect><text class="messageText">msg</text>',
            );
            adaptDarkMermaidSvg(target, theme);
            expect(target.querySelector('rect.rect')!.getAttribute('fill')).not.toBe('rgb(255, 240, 230)');
            expect(target.querySelector<SVGElement>('.messageText')!.style.fill).toBe('');
        }
    });

    it('does nothing on light themes or when diagram overrides theme/custom config', () => {
        for (const theme of ['default', 'forest', 'neutral']) {
            const target = mountSvg(
                '<rect class="rect" fill="rgb(255, 240, 230)"></rect><text class="messageText">msg</text>',
            );
            adaptDarkMermaidSvg(target, theme);
            expect(target.querySelector('rect.rect')!.getAttribute('fill')).toBe('rgb(255, 240, 230)');
            expect(target.querySelector<SVGElement>('.messageText')!.style.fill).toBe('');
        }

        const overriddenTheme = mountSvg(
            '<rect class="rect" fill="rgb(255, 240, 230)"></rect><text class="messageText">msg</text>',
        );
        adaptDarkMermaidSvg(overriddenTheme, 'dark', '%%{init: {"theme": "default"}}%%\nsequenceDiagram');
        expect(overriddenTheme.querySelector('rect.rect')!.getAttribute('fill')).toBe('rgb(255, 240, 230)');

        const frontmatterLight = mountSvg(
            '<rect class="rect" fill="rgb(255, 240, 230)"></rect><text class="messageText">msg</text>',
        );
        adaptDarkMermaidSvg(
            frontmatterLight,
            'dark',
            '---\nconfig:\n  theme: default\n---\nsequenceDiagram',
        );
        expect(frontmatterLight.querySelector('rect.rect')!.getAttribute('fill')).toBe('rgb(255, 240, 230)');

        const customVars = mountSvg(
            '<rect class="rect" fill="rgb(255, 240, 230)"></rect><text class="messageText">msg</text>',
        );
        adaptDarkMermaidSvg(
            customVars,
            'dark',
            '%%{init: {"themeVariables": {"signalTextColor": "#aaa"}}}%%\nsequenceDiagram',
        );
        expect(customVars.querySelector('rect.rect')!.getAttribute('fill')).not.toBe('rgb(255, 240, 230)');
        expect(customVars.querySelector<SVGElement>('.messageText')!.style.fill).toBe('');
    });

    it('preserves textContent of minimal SVGs', () => {
        const target = mountSvg('<text>first:dark</text>');
        adaptDarkMermaidSvg(target, 'dark');
        expect(target.textContent).toBe('first:dark');
    });
});
