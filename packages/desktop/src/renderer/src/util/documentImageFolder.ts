import { isMap, isScalar, parseDocument } from 'yaml'
import { platformPath } from '@/platform'
import { ImageRelativeDirectoryName, type UserPreferences } from '@shared/types/preferences'

const KEY = 'typora-copy-images-to'
const ROOT_KEY = 'typora-root-url'
const YAML_FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

export type DocumentImageFolder =
  | { kind: 'folder'; path: string }
  | { kind: 'invalid' }
  | { kind: 'unsaved' }

export const usesFilenameAssets = (preferences: Pick<UserPreferences,
  'imagePreferRelativeDirectory' | 'imageRelativeDirectoryName'
>): boolean => preferences.imagePreferRelativeDirectory &&
  preferences.imageRelativeDirectoryName === ImageRelativeDirectoryName.FILENAME_ASSETS

const getFrontMatterPath = (markdown: string, key: string): string | null | undefined => {
  const frontMatter = YAML_FRONT_MATTER.exec(markdown)?.[1]
  if (!frontMatter) return
  const document = parseDocument(frontMatter)
  if (!isMap(document.contents) || !document.contents.has(key)) return

  const field: unknown = document.contents.get(key, true)
  if (document.errors.length || !isScalar(field) || typeof field.value !== 'string') return null
  const path = field.value
  const hasPrefix = /^[a-z][\w+.-]*:/i.test(path)
  const windowsVolume = platformPath.sep === '\\' && /^[a-z]:[\\/]/i.test(path)
  if (!path.trim() || path.includes('\0') || /[\r\n]/.test(path) || (hasPrefix && !windowsVolume)) return null
  return path
}

/** Undefined means this document inherits the global image setting. */
export const getDocumentImageFolder = (
  markdown: string,
  pathname: string,
  pendingCreation = false
): DocumentImageFolder | undefined => {
  const folder = getFrontMatterPath(markdown, KEY)
  if (folder === undefined) return
  if (folder === null) return { kind: 'invalid' }
  if (!pathname || pendingCreation) return { kind: 'unsaved' }

  return { kind: 'folder', path: platformPath.resolve(platformPath.dirname(pathname), folder) }
}

export const getDocumentImageRoot = (markdown: string, pathname: string): string | undefined => {
  const value = getFrontMatterPath(markdown, ROOT_KEY)
  if (!value) return
  const basename = pathname ? platformPath.basename(pathname).replace(/\.[^/.]+$/, '') : ''
  const root = value.replace(/\$\{filename\}/g, () => basename)
  if (pathname) return platformPath.resolve(platformPath.dirname(pathname), root)
  if (platformPath.isAbsolute(root)) return platformPath.normalize(root)
}

export const formatLocalImageReference = (path: string, dotPrefix: boolean, siteRoot?: string): string => {
  const normalized = path.replace(/\\/g, '/')
  const encoded = normalized.replace(/[%#?<>"'\p{Cc}]/gu, (char) =>
    char === "'" ? '%27' : encodeURIComponent(char)
  )
  if (siteRoot && /^\/(?!\/)/.test(encoded)) return `file://${encoded.replace(/ /g, '%20')}`
  if (dotPrefix && encoded && !/^(?:\/|[a-z]:|\.\.?\/)/i.test(encoded)) return `./${encoded}`
  return encoded
}
