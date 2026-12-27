import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.hoisted(() => {
  Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
    path: { sep: '/', join: (...parts: string[]) => parts.join('/') }
  } satisfies TestPlatform)
})

// Vitest does not load the inline theme CSS. These cases exercise theme selection.

const loadPdf = async() => {
  return import('@/util/pdf')
}

describe('getCssForOptions', () => {
  beforeEach(() => {
    vi.resetModules()
    window.__MARKTEXT_TAURI_BOOT__ = { paths: { userData: '/userData', resources: '', cwd: '' } }
    Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
      fileUtils: { isFile: async() => false, readFile: async() => '' }
    } satisfies TestPlatform)
  })

  it('academic/liber take the inline-theme branch (no disk access required)', async() => {
    delete window.__MARKTEXT_TAURI_BOOT__
    delete window.__MT_TEST_PLATFORM__?.fileUtils
    const { getCssForOptions } = await loadPdf()

    await expect(getCssForOptions({ theme: 'academic' })).resolves.toBeTypeOf('string')
    await expect(getCssForOptions({ theme: 'liber' })).resolves.toBeTypeOf('string')
  }, 20000)

  it('appends no theme CSS for theme:"default" (disk lookup misses) or {}', async() => {
    const { getCssForOptions } = await loadPdf()
    const def = await getCssForOptions({ theme: 'default' })
    const empty = await getCssForOptions({})

    expect(def).toBe(empty)
    expect(def).not.toContain('Georgia')
    expect(def).toContain('.markdown-body{')
  })

  it('loads a custom theme from the export themes directory', async() => {
    const isFile = vi.fn(async() => true)
    const readFile = vi.fn(async() => '.custom{}')
    Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
      fileUtils: { isFile, readFile }
    } satisfies TestPlatform)

    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ theme: 'mytheme' })

    expect(css).toContain('.custom{}')
    expect(isFile).toHaveBeenCalledWith('/userData/themes/export/mytheme')
  })

  it('omits the disk theme CSS when the theme file is absent', async() => {
    Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
      fileUtils: { isFile: async() => false, readFile: async() => '.custom{}' }
    } satisfies TestPlatform)

    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ theme: 'mytheme' })

    expect(css).not.toContain('.custom{}')
  })

  it('round-trips a disk theme containing CSS child-combinator (>) selectors', async() => {
    // The whole stylesheet is escapeHTML → sanitize → unescapeHTML'd, so a `>`
    // in a theme selector must survive the round-trip unmangled.
    Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
      fileUtils: { isFile: async() => true, readFile: async() => '.a > .b{color:red}' }
    } satisfies TestPlatform)

    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ theme: 'mytheme' })

    expect(css).toContain('.a > .b{color:red}')
  })

  it('emits font-family/size/line-height rules into .markdown-body', async() => {
    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ fontFamily: 'Foo', fontSize: 14, lineHeight: 1.6 })

    expect(css).toContain('font-family:"Noto Music","Noto Sans Math","Foo"')
    expect(css).toContain('"Noto Music","Noto Sans Math"')
    expect(css).toContain('font-size:14px;')
    expect(css).toContain('line-height:1.6;')
    expect(css).toContain('.hf-container{font-family:"Noto Music","Noto Sans Math","Foo"')
  })

  it('emits the font override AFTER theme CSS so "overwrite theme font" wins', async() => {
    // A selected export theme sets its own `.markdown-body { font-size/line-height/
    // font-family }`. The whole point of the "Overwrite theme font" toggle is that
    // the user's font wins over the theme — so the override rule must be emitted
    // AFTER the theme block (same specificity → later wins), otherwise the theme
    // silently clobbers the user's font size / line height / family.
    Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
      fileUtils: {
        isFile: async() => true,
        readFile: async() => '.markdown-body{font-size:99px;line-height:9;font-family:"Theme";}'
      }
    } satisfies TestPlatform)

    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({
      theme: 'mytheme',
      fontFamily: 'Foo',
      fontSize: 14,
      lineHeight: 1.6
    })

    const themeAt = css.indexOf('font-size:99px')
    const overrideAt = css.indexOf('font-size:14px;')
    expect(themeAt).toBeGreaterThanOrEqual(0)
    expect(overrideAt).toBeGreaterThanOrEqual(0)
    // The user's override must come after the theme rule to win the cascade.
    expect(overrideAt).toBeGreaterThan(themeAt)
  })

  it('adds heading auto-numbering CSS when autoNumberingHeadings is set', async() => {
    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ autoNumberingHeadings: true })

    expect(css).toContain('counter-reset')
    expect(css).toContain('h2:before')
  })

  it('hides front matter when showFrontMatter is false, not when true', async() => {
    const { getCssForOptions } = await loadPdf()
    const hidden = await getCssForOptions({ showFrontMatter: false })
    const shown = await getCssForOptions({ showFrontMatter: true })

    expect(hidden).toContain('pre.front-matter{display:none')
    expect(shown).not.toContain('pre.front-matter{display:none')
  })

  it('emits header/footer font-size rules when headerFooterFontSize is set', async() => {
    const { getCssForOptions } = await loadPdf()
    const css = await getCssForOptions({ headerFooterFontSize: 9 })

    expect(css).toContain('font-size: 9px;')
    expect(css).toContain('.page-header .hf-container')
  })

  it('wraps printable CSS in an @media print @page block by default', async() => {
    const { getCssForOptions } = await loadPdf()
    const printable = await getCssForOptions({})
    const styledHtml = await getCssForOptions({ type: 'styledHtml' })

    expect(printable).toContain('@media print{@page{')
    expect(printable).toContain('margin: 20mm 15mm 20mm 15mm')
    expect(styledHtml).not.toContain('@media print')
    for (const type of ['png', 'jpeg']) {
      const image = await getCssForOptions({ type })
      expect(image).not.toContain('@media print')
    }
  })
})

describe('getHtmlToc', () => {
  it('renders a "Table of Contents" title and excludes the top H1 by default', async() => {
    const { getHtmlToc } = await loadPdf()
    const toc = [
      { lvl: 1, content: 'Top', slug: 'top' },
      { lvl: 2, content: 'Sub', slug: 'sub' }
    ]
    const html = getHtmlToc(toc, {})

    expect(html).toContain('class="toc-title"')
    expect(html).toContain('Table of Contents')
    expect(html).not.toContain('href="#top"')
    expect(html).toContain('href="#sub"')
  })

  it('includes the top heading and honors a custom tocTitle', async() => {
    const { getHtmlToc } = await loadPdf()
    const toc = [
      { lvl: 1, content: 'Top', slug: 'top' },
      { lvl: 2, content: 'Sub', slug: 'sub' }
    ]
    const html = getHtmlToc(toc, { tocTitle: 'Contents', tocIncludeTopHeading: true })

    expect(html).toContain('Contents')
    expect(html).toContain('href="#top"')
    expect(html).toContain('href="#sub"')
  })

  it('clones its input — repeated calls are stable (the helper shifts internally)', async() => {
    const { getHtmlToc } = await loadPdf()
    const toc = [
      { lvl: 1, content: 'Top', slug: 'top' },
      { lvl: 2, content: 'Sub', slug: 'sub' }
    ]
    const first = getHtmlToc(toc, { tocIncludeTopHeading: true })
    const second = getHtmlToc(toc, { tocIncludeTopHeading: true })

    expect(second).toBe(first)
    expect(toc).toHaveLength(2)
    expect(toc[0]).toEqual({ lvl: 1, content: 'Top', slug: 'top' })
  })

  it('uses assigned export IDs even when they differ from the heading text', async() => {
    const { getHtmlToc } = await loadPdf()
    const toc = [
      { lvl: 2, content: 'Installation', slug: 'custom-id' },
      { lvl: 2, content: 'Installation', slug: 'installation-2' }
    ]
    const html = getHtmlToc(toc, { tocIncludeTopHeading: true })

    expect(html).toContain('href="#custom-id"')
    expect(html).toContain('href="#installation-2"')
  })

  it('renders the engine `contentHtml` for entries when present (#3110)', async() => {
    const { getHtmlToc } = await loadPdf()
    const html = getHtmlToc(
      [{ lvl: 2, content: 'Sub', contentHtml: '<strong>Sub</strong>', slug: 'sub' }],
      { tocIncludeTopHeading: true }
    )

    expect(html).toContain('<strong>Sub</strong>')
  })

  it('preserves inline diff styling while stripping unrelated classes and attributes', async() => {
    const { getHtmlToc } = await loadPdf()
    const html = getHtmlToc([{
      lvl: 2,
      slug: 'changes',
      content: 'added removed',
      contentHtml: '<ins class="idiff addition extra" onclick="alert(1)">added</ins> <del class="idiff deletion">removed</del> <span class="page-footer" style="color:red">plain</span>'
    }])
    const doc = new DOMParser().parseFromString(html, 'text/html')

    expect(doc.querySelector('.toc-container ins')?.className).toBe('idiff addition')
    expect(doc.querySelector('.toc-container del')?.className).toBe('idiff deletion')
    expect(doc.querySelector('.toc-container [onclick], .toc-container [style], .page-footer, .extra')).toBeNull()
  })

  it('returns an empty string when the TOC has no qualifying entries', async() => {
    const { getHtmlToc } = await loadPdf()
    expect(getHtmlToc([{ lvl: 1, content: 'Only', slug: 'only' }], {})).toBe('')
    expect(getHtmlToc([], {})).toBe('')
  })
})
