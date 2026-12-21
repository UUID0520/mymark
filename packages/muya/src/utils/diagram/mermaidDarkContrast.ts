interface IRgbaColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

const LIGHT_NAMED_COLORS: Readonly<Record<string, [number, number, number]>> = {
    white: [255, 255, 255],
    aliceblue: [240, 248, 255],
    antiquewhite: [250, 235, 215],
    aqua: [0, 255, 255],
    aquamarine: [127, 255, 212],
    azure: [240, 255, 255],
    beige: [245, 245, 220],
    bisque: [255, 228, 196],
    blanchedalmond: [255, 235, 205],
    chartreuse: [127, 255, 0],
    cornsilk: [255, 248, 220],
    cyan: [0, 255, 255],
    floralwhite: [255, 250, 240],
    ghostwhite: [248, 248, 255],
    gold: [255, 215, 0],
    greenyellow: [173, 255, 47],
    honeydew: [240, 255, 240],
    ivory: [255, 255, 240],
    khaki: [240, 230, 140],
    lavender: [230, 230, 250],
    lavenderblush: [255, 240, 245],
    lawngreen: [124, 252, 0],
    lemonchiffon: [255, 250, 205],
    lightblue: [173, 216, 230],
    lightcoral: [240, 128, 128],
    lightcyan: [224, 255, 255],
    lightgoldenrodyellow: [250, 250, 210],
    lightgray: [211, 211, 211],
    lightgreen: [144, 238, 144],
    lightgrey: [211, 211, 211],
    lightpink: [255, 182, 193],
    lightsalmon: [255, 160, 122],
    lightskyblue: [135, 206, 250],
    lightyellow: [255, 255, 224],
    lime: [0, 255, 0],
    linen: [250, 240, 230],
    mintcream: [245, 255, 250],
    mistyrose: [255, 228, 225],
    moccasin: [255, 228, 181],
    navajowhite: [255, 222, 173],
    oldlace: [253, 245, 230],
    palegoldenrod: [238, 232, 170],
    palegreen: [152, 251, 152],
    paleturquoise: [175, 238, 238],
    papayawhip: [255, 239, 213],
    peachpuff: [255, 218, 185],
    pink: [255, 192, 203],
    plum: [221, 160, 221],
    powderblue: [176, 224, 230],
    seashell: [255, 245, 238],
    silver: [192, 192, 192],
    skyblue: [135, 206, 235],
    snow: [255, 250, 250],
    springgreen: [0, 255, 127],
    thistle: [216, 191, 216],
    turquoise: [64, 224, 208],
    wheat: [245, 222, 179],
    whitesmoke: [245, 245, 245],
    yellow: [255, 255, 0],
};

const DARK_THEME_RE = /(?:^|-)dark(?:-|$)/i;
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const INIT_DIRECTIVE_RE = /%%\{([\s\S]*?)\}%%/g;
const YAML_THEME_RE = /^\s*theme\s*:\s*['"]?([\w-]+)['"]?/m;
const YAML_CUSTOM_THEME_RE = /^\s*(?:themeVariables|themeCSS)\s*:/m;
const JSON_THEME_RE = /['"]?theme['"]?\s*:\s*['"]([\w-]+)['"]/;
const JSON_CUSTOM_THEME_RE = /['"]?(?:themeVariables|themeCSS)['"]?\s*:/;
const HEX_RE = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const RGB_COMMA_RE = /^rgba?\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)(?:\s*,\s*([\d.]+%?))?\s*\)$/i;
const RGB_SPACE_RE = /^rgba?\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i;
const HSL_COMMA_RE = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+%?))?\s*\)$/i;
const HSL_SPACE_RE = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?))?\s*\)$/i;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function parseChannel(raw: string): number {
    const value = raw.endsWith('%') ? (Number.parseFloat(raw) / 100) * 255 : Number.parseFloat(raw);
    return clamp(value, 0, 255);
}

function parseAlpha(raw: string | undefined): number {
    if (raw === undefined)
        return 1;
    const value = raw.endsWith('%') ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw);
    return clamp(value, 0, 1);
}

function parseHexColor(normalized: string): IRgbaColor | null {
    const match = HEX_RE.exec(normalized);
    if (!match)
        return null;
    const hex = match[1];
    if (hex.length === 3 || hex.length === 4) {
        const r = Number.parseInt(hex[0] + hex[0], 16);
        const g = Number.parseInt(hex[1] + hex[1], 16);
        const b = Number.parseInt(hex[2] + hex[2], 16);
        const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1;
        return { r, g, b, a };
    }
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    const hue = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let rPrime = 0;
    let gPrime = 0;
    let bPrime = 0;

    if (hue < 60) {
        [rPrime, gPrime, bPrime] = [c, x, 0];
    }
    else if (hue < 120) {
        [rPrime, gPrime, bPrime] = [x, c, 0];
    }
    else if (hue < 180) {
        [rPrime, gPrime, bPrime] = [0, c, x];
    }
    else if (hue < 240) {
        [rPrime, gPrime, bPrime] = [0, x, c];
    }
    else if (hue < 300) {
        [rPrime, gPrime, bPrime] = [x, 0, c];
    }
    else {
        [rPrime, gPrime, bPrime] = [c, 0, x];
    }

    return [
        Math.round((rPrime + m) * 255),
        Math.round((gPrime + m) * 255),
        Math.round((bPrime + m) * 255),
    ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;
    const l = (max + min) / 2;

    if (delta === 0)
        return [0, 0, l];

    const s = delta / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (max === rn)
        h = 60 * (((gn - bn) / delta) % 6);
    else if (max === gn)
        h = 60 * ((bn - rn) / delta + 2);
    else
        h = 60 * ((rn - gn) / delta + 4);

    return [(h + 360) % 360, s, l];
}

function parseColor(rawColor: string): IRgbaColor | null {
    const normalized = rawColor.trim().toLowerCase();
    if (!normalized || normalized === 'none' || normalized === 'transparent')
        return null;

    const named = LIGHT_NAMED_COLORS[normalized];
    if (named)
        return { r: named[0], g: named[1], b: named[2], a: 1 };

    const hex = parseHexColor(normalized);
    if (hex)
        return hex;

    const rgbMatch = RGB_COMMA_RE.exec(normalized) ?? RGB_SPACE_RE.exec(normalized);
    if (rgbMatch) {
        return {
            r: parseChannel(rgbMatch[1]),
            g: parseChannel(rgbMatch[2]),
            b: parseChannel(rgbMatch[3]),
            a: parseAlpha(rgbMatch[4]),
        };
    }

    const hslMatch = HSL_COMMA_RE.exec(normalized) ?? HSL_SPACE_RE.exec(normalized);
    if (hslMatch) {
        const h = Number.parseFloat(hslMatch[1]);
        const s = clamp(Number.parseFloat(hslMatch[2]) / 100, 0, 1);
        const l = clamp(Number.parseFloat(hslMatch[3]) / 100, 0, 1);
        const [r, g, b] = hslToRgb(h, s, l);
        return { r, g, b, a: parseAlpha(hslMatch[4]) };
    }

    return null;
}

function linearizeChannel(channel: number): number {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance({ r, g, b }: Pick<IRgbaColor, 'r' | 'g' | 'b'>): number {
    return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

export function isDarkMermaidTheme(theme: string): boolean {
    return DARK_THEME_RE.test(theme);
}

export function resolveEffectiveMermaidTheme(
    fallbackTheme: string,
    code?: string,
): { theme: string; hasCustomThemeConfig: boolean } {
    if (!code)
        return { theme: fallbackTheme, hasCustomThemeConfig: false };

    let explicitTheme: string | undefined;
    let hasCustomThemeConfig = false;

    const frontmatterMatch = FRONTMATTER_RE.exec(code);
    if (frontmatterMatch) {
        const frontmatter = frontmatterMatch[1];
        const themeMatch = YAML_THEME_RE.exec(frontmatter);
        if (themeMatch)
            explicitTheme = themeMatch[1];
        if (YAML_CUSTOM_THEME_RE.test(frontmatter))
            hasCustomThemeConfig = true;
    }

    for (const match of code.matchAll(INIT_DIRECTIVE_RE)) {
        const body = match[1];
        const themeMatch = JSON_THEME_RE.exec(body);
        if (themeMatch)
            explicitTheme = themeMatch[1];
        if (JSON_CUSTOM_THEME_RE.test(body))
            hasCustomThemeConfig = true;
    }

    return {
        theme: explicitTheme ?? fallbackTheme,
        hasCustomThemeConfig,
    };
}

export function darkenLightFillForDarkMode(rawColor: string): string | null {
    const parsed = parseColor(rawColor);
    if (!parsed || parsed.a <= 0.25 || relativeLuminance(parsed) < 0.45)
        return null;

    const [h, s] = rgbToHsl(parsed.r, parsed.g, parsed.b);
    const sOut = s < 0.08 ? s : Math.min(0.42, Math.max(0.28, s * 0.5));
    const [rOut, gOut, bOut] = hslToRgb(h, sOut, 0.22);
    return parsed.a < 1
        ? `rgba(${rOut}, ${gOut}, ${bOut}, ${parsed.a})`
        : `rgb(${rOut}, ${gOut}, ${bOut})`;
}

function setStyleFill(svg: Element, selector: string, color: string): void {
    for (const el of Array.from(svg.querySelectorAll<SVGElement>(selector))) {
        if (!el.style.fill)
            el.style.fill = color;
    }
}

function setStyleStroke(svg: Element, selector: string, color: string): void {
    for (const el of Array.from(svg.querySelectorAll<SVGElement>(selector))) {
        if (!el.style.stroke)
            el.style.stroke = color;
    }
}

// Mermaid's dark theme keeps author-specified pastel `rect rgb(...)` fills verbatim and ignores
// `themeVariables` overrides in v11/v12, leaving lightgrey text unreadable inside highlight blocks.
export function adaptDarkMermaidSvg(
    target: HTMLElement,
    fallbackTheme: string,
    code?: string,
): void {
    const effective = resolveEffectiveMermaidTheme(fallbackTheme, code);
    if (!isDarkMermaidTheme(effective.theme))
        return;

    const svg = target.querySelector('svg');
    if (!svg)
        return;

    for (const rect of Array.from(svg.querySelectorAll<SVGElement>('rect.rect'))) {
        const rawFill = rect.style.fill || rect.getAttribute('fill') || '';
        const darkened = darkenLightFillForDarkMode(rawFill);
        if (!darkened)
            continue;
        rect.setAttribute('fill', darkened);
        if (rect.style.fill)
            rect.style.fill = darkened;
        const strokeAttr = rect.getAttribute('stroke');
        const hasVisibleStroke = Boolean(rect.style.stroke || (strokeAttr && strokeAttr !== 'none'));
        if (!hasVisibleStroke) {
            rect.setAttribute('stroke', 'rgba(255, 255, 255, 0.14)');
            rect.setAttribute('stroke-width', '1');
        }
    }

    if (effective.theme !== 'dark' || effective.hasCustomThemeConfig)
        return;

    setStyleFill(svg, '.messageText, .loopText, .loopText > tspan', '#e6edf3');
    setStyleFill(
        svg,
        '.labelText, .labelText > tspan, text.actor, text.actor > tspan, .noteText, .noteText > tspan',
        '#f0f6fc',
    );
    setStyleStroke(svg, '.messageLine0, .messageLine1', '#cbd5e1');
    setStyleStroke(svg, '.loopLine', '#94a3b8');
    setStyleStroke(svg, '.actor-line', '#8b949e');

    for (const path of Array.from(
        svg.querySelectorAll<SVGElement>(
            'marker[id*="arrowhead"] path, marker[id*="filled-head"] path, marker[id*="crosshead"] path',
        ),
    )) {
        if (!path.style.stroke)
            path.style.stroke = '#cbd5e1';
        if (!path.style.fill && path.getAttribute('fill') !== 'none')
            path.style.fill = '#cbd5e1';
    }
}
