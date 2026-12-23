import { describe, expect, it } from 'vitest'
import { getDocumentImageFolder } from '@/util/documentImageFolder'

const pathname = '/notes/tutorial.md'
const frontMatter = (metadata: string): string => [
  '---',
  metadata,
  '---',
  '',
  '# Tutorial'
].join('\n')

describe('document image folder', () => {
  it('resolves an imported Typora path relative to the document', () => {
    const markdown = frontMatter('title: Tutorial\ntypora-copy-images-to: ../media/tutorial.assets')
    expect(getDocumentImageFolder(markdown, pathname)).toEqual({
      kind: 'folder',
      path: '/media/tutorial.assets'
    })
  })

  it('reads quoted keys and paths in a BOM-prefixed Windows text file', () => {
    const markdown = '\uFEFF' + frontMatter(
      '"typora-copy-images-to": "图片 #1" # Work images'
    ).replaceAll('\n', '\r\n')

    expect(getDocumentImageFolder(markdown, pathname)).toEqual({
      kind: 'folder',
      path: '/notes/图片 #1'
    })
  })

  it('uses a configured absolute folder directly', () => {
    expect(getDocumentImageFolder(frontMatter('typora-copy-images-to: /images'), pathname))
      .toEqual({ kind: 'folder', path: '/images' })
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
    'typora-copy-images-to: first\ntypora-copy-images-to: second'
  ])('rejects an unusable configured folder instead of treating it as absent', (metadata) => {
    expect(getDocumentImageFolder(frontMatter(metadata), pathname)).toEqual({ kind: 'invalid' })
  })

  it('requires a real document location before persisting', () => {
    const markdown = frontMatter('typora-copy-images-to: tutorial.assets')
    expect(getDocumentImageFolder(markdown, '')).toEqual({ kind: 'unsaved' })
    expect(getDocumentImageFolder(markdown, pathname, true)).toEqual({ kind: 'unsaved' })
  })
})
