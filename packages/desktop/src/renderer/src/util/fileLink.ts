import { hasMarkdownExtension, platformPath } from '@/platform/path'

export const fileLinkHref = (path: string): string => {
  const portablePath = platformPath.sep === '\\' ? path.replace(/\\/g, '/') : path
  return portablePath.split('/').map(segment =>
    encodeURIComponent(segment).replace(/[()]/g, char => `%${char.charCodeAt(0).toString(16)}`)
  ).join('/').replace(/^([a-z])%3A\//i, '$1:/')
}

export const fileLinksAsMarkdown = (paths: string[], documentPath?: string): string =>
  [...new Set(paths)].filter(path => platformPath.isAbsolute(path)).map((path) => {
    const filename = platformPath.basename(path)
    const name = hasMarkdownExtension(filename) ? filename.slice(0, -platformPath.extname(filename).length) : filename
    const label = (name || path).replace(/[\\[\]`*_<>|]/g, '\\$&').replace(/[\r\n]/g, ' ')
    const destination = documentPath && platformPath.isAbsolute(documentPath)
      ? platformPath.relative(platformPath.dirname(documentPath), path) || '.'
      : path
    return `[${label}](${fileLinkHref(destination)})`
  }).join(' ')
