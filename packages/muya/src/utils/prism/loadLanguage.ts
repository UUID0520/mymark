import components from 'prismjs/components.js';
import getLoader from 'prismjs/dependencies';

export interface ILangLoadStatus {
    lang: string;
    status: 'noexist' | 'cached' | 'loaded';
}
export const loadedLanguages = new Set([
    'markup',
    'css',
    'clike',
    'javascript',
]);

const { languages } = components;

// Prism omits c++/h++ aliases; register them once on the shared language table (#2910).
if (languages.cpp) {
    const existing = languages.cpp.alias;
    const alias = Array.isArray(existing) ? [...existing] : existing ? [existing] : [];
    for (const name of ['c++', 'h++']) {
        if (!alias.includes(name))
            alias.push(name);
    }
    languages.cpp.alias = alias;
}

function normalizeLangKey(lang: string): string {
    return lang.trim().toLowerCase();
}

function hasPrismLanguage(lang: string): boolean {
    return lang !== 'meta' && Object.hasOwn(languages, lang);
}

export function transformAliasToOrigin(langs: string[]) {
    const result = [];

    for (const rawLang of langs) {
        const lang = normalizeLangKey(rawLang);
        if (!lang) {
            result.push('');
            continue;
        }
        if (hasPrismLanguage(lang)) {
            result.push(lang);
        }
        else {
            const language = Object.keys(languages).find((name) => {
                if (name === 'meta')
                    return false;
                const l = languages[name];
                if (l.alias) {
                    return (
                        (typeof l.alias === 'string' && l.alias.toLowerCase() === lang)
                        || (Array.isArray(l.alias) && l.alias.some((a: string) => a.toLowerCase() === lang))
                    );
                }

                return false;
            });

            if (language) {
                result.push(language);
            }
            else {
                result.push(lang);
            }
        }
    }

    return result;
}

interface IPrismLike {
    languages: Record<string, unknown>;
}

function initLoadLanguage(Prism: IPrismLike) {
    return async function loadLanguages(langs?: string[] | string) {
        if (!langs)
            langs = Object.keys(languages).filter(lang => lang !== 'meta');

        if (langs && !langs.length) {
            return Promise.reject(
                new Error(
                    'The first parameter should be a list of load languages or single language.',
                ),
            );
        }

        if (!Array.isArray(langs))
            langs = [langs];

        const resolvedLangs = transformAliasToOrigin(langs).filter(Boolean);
        if (!resolvedLangs.length)
            return [];

        const statuses: ILangLoadStatus[] = [];
        // Include grammars loaded externally; getLoader ignores unknown IDs.
        const loaded = [...loadedLanguages, ...Object.keys(Prism.languages)];

        const loadComponent = async (lang: string): Promise<void> => {
            if (!hasPrismLanguage(lang)) {
                statuses.push({ lang, status: 'noexist' });
                return;
            }
            if (loadedLanguages.has(lang)) {
                statuses.push({ lang, status: 'cached' });
                return;
            }
            delete Prism.languages[lang];
            await import(
                `../../../node_modules/prismjs/components/prism-${lang}.js`,
            );
            loadedLanguages.add(lang);
            statuses.push({ lang, status: 'loaded' });
        };

        // Load dependencies before their dependents: cpp extends c and cannot register first.
        await getLoader(components, resolvedLangs, loaded).load(loadComponent, {
            series: (before: Promise<void>, after: () => Promise<void>) =>
                before.then(after),
            parallel: (values: Promise<void>[]) => Promise.all(values),
        });

        return statuses;
    };
}

export default initLoadLanguage;
