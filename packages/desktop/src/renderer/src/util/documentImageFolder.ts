import { isMap, isScalar, parseDocument } from 'yaml'
import { platformPath } from '@/platform'

const KEY = 'typora-copy-images-to'
const YAML_FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

export type DocumentImageFolder =
  | { kind: 'folder'; path: string }
  | { kind: 'invalid' }
  | { kind: 'unsaved' }

/** Undefined means this document inherits the global image setting. */
export const getDocumentImageFolder = (
  markdown: string,
  pathname: string,
  pendingCreation = false
): DocumentImageFolder | undefined => {
  const frontMatter = YAML_FRONT_MATTER.exec(markdown)?.[1]
  if (!frontMatter) return
  const document = parseDocument(frontMatter)
  if (!isMap(document.contents) || !document.contents.has(KEY)) return

  const field: unknown = document.contents.get(KEY, true)
  if (document.errors.length || !isScalar(field) || typeof field.value !== 'string') {
    return { kind: 'invalid' }
  }

  const folder = field.value
  const hasPrefix = /^[a-z][\w+.-]*:/i.test(folder)
  const windowsVolume = platformPath.sep === '\\' && /^[a-z]:[\\/]/i.test(folder)
  if (!folder.trim() || folder.includes('\0') || /[\r\n]/.test(folder) ||
    (hasPrefix && !windowsVolume)) return { kind: 'invalid' }
  if (!pathname || pendingCreation) return { kind: 'unsaved' }

  return { kind: 'folder', path: platformPath.resolve(platformPath.dirname(pathname), folder) }
}
