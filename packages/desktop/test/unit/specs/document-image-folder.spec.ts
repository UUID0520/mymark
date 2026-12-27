import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPlatformPath, type PlatformPath } from 'common/filesystem/platformPath'
import { formatLocalImageReference, getDocumentImageFolder, getDocumentImageRoot } from '@/util/documentImageFolder'

// Drive both POSIX and win32 implementations regardless of the host OS running
// the suite (CI runs on ubuntu-latest and windows-latest).
const pathHolder = vi.hoisted(() => ({
  current: null as PlatformPath | null
}))
vi.mock('@/platform', () => ({
  platformPath: new Proxy(
    {},
    {
      get(_target, prop) {
        const active = pathHolder.current as PlatformPath
        const value = active[prop as keyof PlatformPath]
        return typeof value === 'function' ? value.bind(active) : value
      }
    }
  )
}))

pathHolder.current = createPlatformPath(false)

const pathname = '/notes/tutorial.md'
const frontMatter = (metadata: string): string =>
  ['---', metadata, '---', '', '# Tutorial'].join('\n')

describe('document image URLs', () => {
  it('resolves the Typora website root relative to the current document', () => {
    const markdown = frontMatter('"typora-root-url": "../网站 #1"')
    expect(getDocumentImageRoot(markdown, pathname)).toBe('/网站 #1')
    expect(getDocumentImageRoot(markdown, '')).toBeUndefined()
    expect(getDocumentImageRoot(frontMatter('typora-root-url: ../${filename}'), pathname)).toBe('/tutorial')
  })

  it('escapes URL delimiters from the filesystem and adds a single relative prefix', () => {
    expect(formatLocalImageReference('img/产品 图#1%20.png', true)).toBe('./img/产品 图%231%2520.png')
    expect(formatLocalImageReference('./img/a.png', true)).toBe('./img/a.png')
    expect(formatLocalImageReference('../img/a.png', true)).toBe('../img/a.png')
    expect(formatLocalImageReference('/img/a #.png', true, '/website')).toBe('file:///img/a%20%23.png')
  })
})

describe('document image folder (POSIX)', () => {
  it('resolves an imported Typora path relative to the document', () => {
    const markdown = frontMatter('title: Tutorial\ntypora-copy-images-to: ../media/tutorial.assets')
    expect(getDocumentImageFolder(markdown, pathname)).toEqual({
      kind: 'folder',
      path: '/media/tutorial.assets'
    })
  })

  it('reads quoted keys and paths in a BOM-prefixed Windows text file', () => {
    const markdown =
      '\uFEFF' +
      frontMatter('"typora-copy-images-to": "图片 #1" # Work images').replaceAll('\n', '\r\n')

    expect(getDocumentImageFolder(markdown, pathname)).toEqual({
      kind: 'folder',
      path: '/notes/图片 #1'
    })
  })

  it('uses a configured absolute folder directly', () => {
    expect(getDocumentImageFolder(frontMatter('typora-copy-images-to: /images'), pathname)).toEqual(
      { kind: 'folder', path: '/images' }
    )
  })

  it.each([
    '# Tutorial\n\n---\ntypora-copy-images-to: directory\n---',
    frontMatter('title: Tutorial'),
    frontMatter('project:\n  typora-copy-images-to: directory')
  ])('inherits global settings without a top-level document override', (markdown) => {
    expect(getDocumentImageFolder(markdown, pathname)).toBeUndefined()
  })

  it.each([
    'typora-copy-images-to:',
    'typora-copy-images-to: [images]',
    'typora-copy-images-to: https://example.com/images/',
    'typora-copy-images-to: "/a\\0b"',
    'typora-copy-images-to: first\ntypora-copy-images-to: second',
    'typora-copy-images-to: C:\\assets\\images'
  ])('rejects an unusable configured folder instead of treating it as absent', (metadata) => {
    expect(getDocumentImageFolder(frontMatter(metadata), pathname)).toEqual({ kind: 'invalid' })
  })

  it('requires a real document location before persisting', () => {
    const markdown = frontMatter('typora-copy-images-to: tutorial.assets')
    expect(getDocumentImageFolder(markdown, '')).toEqual({ kind: 'unsaved' })
    expect(getDocumentImageFolder(markdown, pathname, true)).toEqual({ kind: 'unsaved' })
  })
})

describe('document image folder (Windows)', () => {
  const winPathname = 'C:\\notes\\sub\\tutorial.md'

  afterEach(() => {
    pathHolder.current = createPlatformPath(false)
  })

  const runOnWindows = () => {
    pathHolder.current = createPlatformPath(true)
  }

  it('resolves forward-slash and backslash relative paths against the document directory', () => {
    runOnWindows()
    for (const folder of ['../media/tutorial.assets', '..\\media\\tutorial.assets']) {
      const metadata = `typora-copy-images-to: ${JSON.stringify(folder)}`
      expect(getDocumentImageFolder(frontMatter(metadata), winPathname)).toEqual({
        kind: 'folder',
        path: 'C:\\notes\\media\\tutorial.assets'
      })
    }
    expect(
      getDocumentImageFolder(frontMatter('typora-copy-images-to: .\\images'), winPathname)
    ).toEqual({ kind: 'folder', path: 'C:\\notes\\sub\\images' })
  })

  it('accepts Windows drive-letter absolute folders and normalizes forward slashes', () => {
    runOnWindows()
    for (const folder of ['D:\\assets\\images', 'D:/assets/images']) {
      const metadata = `typora-copy-images-to: "${folder.replace(/\\/g, '\\\\')}"`
      expect(getDocumentImageFolder(frontMatter(metadata), winPathname)).toEqual({
        kind: 'folder',
        path: 'D:\\assets\\images'
      })
    }
    expect(
      getDocumentImageFolder(frontMatter('typora-copy-images-to: C:/images'), winPathname)
    ).toEqual({ kind: 'folder', path: 'C:\\images' })
  })

  it('resolves root-relative folders against the document drive, not the process drive', () => {
    runOnWindows()
    expect(getDocumentImageRoot(frontMatter('typora-root-url: /website'), winPathname)).toBe('C:\\website')
    expect(
      getDocumentImageFolder(frontMatter('typora-copy-images-to: /images'), winPathname)
    ).toEqual({ kind: 'folder', path: 'C:\\images' })
  })

  it('preserves UNC share folders on Windows (plain and escaped double-quoted YAML)', () => {
    runOnWindows()
    const plain = String.raw`typora-copy-images-to: \\server\share\images`
    const quoted = String.raw`typora-copy-images-to: "\\\\server\\share\\images"`
    for (const metadata of [plain, quoted]) {
      expect(getDocumentImageFolder(frontMatter(metadata), winPathname)).toEqual({
        kind: 'folder',
        path: String.raw`\\server\share\images`
      })
    }
  })

  it('treats single-backslash YAML escapes in double-quoted paths as invalid YAML or escapes', () => {
    runOnWindows()
    // In YAML double quotes `\s` is an invalid escape sequence, so this is rejected
    // rather than silently falling back to global settings.
    const metadata = String.raw`typora-copy-images-to: "\\server\share\images"`
    expect(getDocumentImageFolder(frontMatter(metadata), winPathname)).toEqual({ kind: 'invalid' })
  })

  it.each([
    'typora-copy-images-to: C:images',
    'typora-copy-images-to: c:images',
    'typora-copy-images-to: file:///C:/images',
    String.raw`typora-copy-images-to: "D:\bad\0name"`
  ])('rejects ambiguous drive-relative or URL-style Windows folders: %s', (metadata) => {
    runOnWindows()
    expect(getDocumentImageFolder(frontMatter(metadata), winPathname)).toEqual({ kind: 'invalid' })
  })

  it('still resolves relative paths from Windows-style paths with CRLF and BOM', () => {
    runOnWindows()
    const markdown = ('\uFEFF' + frontMatter('"typora-copy-images-to": "图片 资源"')).replaceAll(
      '\n',
      '\r\n'
    )
    expect(getDocumentImageFolder(markdown, 'D:/工作/笔记/文档.md')).toEqual({
      kind: 'folder',
      path: 'D:\\工作\\笔记\\图片 资源'
    })
  })

  it('requires a saved Windows document location before persisting', () => {
    runOnWindows()
    const markdown = frontMatter('typora-copy-images-to: tutorial.assets')
    expect(getDocumentImageFolder(markdown, '')).toEqual({ kind: 'unsaved' })
    expect(getDocumentImageFolder(markdown, winPathname, true)).toEqual({ kind: 'unsaved' })
  })
})
