import bus from '../bus'
import {
  fileUtils,
  hasMarkdownExtension,
  invokeChannel,
  isChildOfDirectory,
  platformPath,
  sendChannel
} from '@/platform'
import { delay } from '@/util'
import { FileSearcher } from '@/node/ripgrepSearcher'
import type { EditorState } from '@/store/editor'
import getCommandDescriptionById from './descriptions'
import notice from '@/services/notification'
import { t } from '../i18n'
import type { RecentDocument } from '@shared/types/ipc'

const PROJECT_RESULT_LIMIT = 30

interface QuickOpenMatch {
  priority: number
  gaps: number
  index: number
}

interface RankedPath {
  pathname: string
  removable: boolean
  match: QuickOpenMatch
}

const orderedMatch = (value: string, parts: string[], priority: number): QuickOpenMatch | null => {
  let index = -1
  let offset = 0
  let length = 0
  for (const part of parts) {
    const next = value.indexOf(part, offset)
    if (next < 0) return null
    if (index < 0) index = next
    offset = next + part.length
    length += part.length
  }
  return { priority, gaps: offset - Math.max(0, index) - length, index }
}

const compareMatches = (first: RankedPath, second: RankedPath): number =>
  first.match.priority - second.match.priority ||
  first.match.gaps - second.match.gaps ||
  first.match.index - second.match.index

const createPathMatcher = (rawQuery: string): ((pathname: string) => QuickOpenMatch | null) => {
  const query = rawQuery.replaceAll('\\', '/').toLowerCase()
  const matchPath = query.includes('/')
  const hasWildcard = query.includes('*')
  const includeExtension = hasMarkdownExtension(query)
  const parts = hasWildcard ? query.split('*').filter(Boolean) : [query]
  const letters = [...query]
  return (pathname) => {
    const path = pathname.replaceAll('\\', '/').toLowerCase()
    if (matchPath) return orderedMatch(path, parts, 0)

    const name = platformPath.basename(pathname).toLowerCase()
    if (hasWildcard) {
      return orderedMatch(name, parts, 2) ?? orderedMatch(path, parts, 4)
    }

    const stem = !includeExtension && hasMarkdownExtension(name)
      ? name.slice(0, name.lastIndexOf('.'))
      : name
    const index = stem.indexOf(query)
    if (index >= 0) {
      const priority = stem === query ? 0 : index === 0 ? 1 : 2
      return { priority, gaps: 0, index }
    }
    return orderedMatch(stem, letters, 3) ?? orderedMatch(path, parts, 4)
  }
}

const escapeGlob = (value: string): string =>
  value.replace(/[?[\]{}]/g, (character) => `[${character}]`)

interface QuickOpenSubcommand {
  id: string
  description?: string
  title?: string
  group?: string
  removable?: boolean
}

interface FolderState {
  projectTree: { pathname: string } | null
  availableRoots?: { pathname: string }[]
  FILE_LABEL?: (pathname: string) => string
}
type RootState = { editor: EditorState; project: FolderState; [key: string]: unknown }

type CancelFn = (() => void) | null

class QuickOpenCommand {
  id: string
  description: string
  placeholder: string
  shortcut: string | null
  noResultsText: string
  subcommands: QuickOpenSubcommand[]
  subcommandSelectedIndex: number
  private _editorState: EditorState
  private _folderState: FolderState
  private _directorySearcher: FileSearcher
  private _cancelFn: CancelFn
  private _sequence = 0
  private _recentDocuments: RecentDocument[] = []
  private _recentPaths = new Set<string>()

  constructor(rootState: RootState) {
    this.id = 'file.quick-open'
    this.description = getCommandDescriptionById('file.quick-open')
    this.placeholder = t('commandPalette.placeholders.searchFileToOpen')
    this.shortcut = null
    this.noResultsText = t('commandPalette.noRecentFiles')

    this.subcommands = []
    this.subcommandSelectedIndex = -1

    this._editorState = rootState.editor
    this._folderState = rootState.project

    this._directorySearcher = new FileSearcher()
    this._cancelFn = null
  }

  search = async(query: string): Promise<QuickOpenSubcommand[]> => {
    const sequence = ++this._sequence
    this._cancelFn?.()
    this._cancelFn = null
    if (!query) return this.subcommands.map(item => ({ ...item, ...this._getPath(item.id) }))
    const timeout = delay(300)
    this._cancelFn = () => timeout.cancel()
    await timeout
    if (sequence !== this._sequence) throw new Error('')
    const result = await this._doSearch(query)
    if (sequence !== this._sequence) throw new Error('')
    return result
  }

  run = async(): Promise<void> => {
    const { _editorState } = this
    this.noResultsText = t('commandPalette.noRecentFiles')
    this._recentDocuments = await this._getRecentDocuments()
    this._recentPaths = new Set(this._recentDocuments.map((document) => document.pathname))

    if (
      !this._roots().length &&
      _editorState.tabs.length === 0 &&
      this._recentDocuments.length === 0
    ) {
      throw new Error(null as unknown as string)
    }

    this.subcommands = this._buildSubcommands()
  }

  execute = async(): Promise<void> => {
    // Timeout to hide the command palette and then show again to prevent issues.
    await delay(100)
    bus.emit('show-command-palette', this)
  }

  executeSubcommand = async(id: string): Promise<void> => {
    const { windowId } = window.marktext?.env ?? { windowId: -1 }
    sendChannel('mt::open-file-by-window-id', windowId, id)
  }

  removeItem = (id: string): void => {
    this.subcommands = this.subcommands.filter((item) => item.id !== id)
    this._recentDocuments = this._recentDocuments.filter((document) => document.pathname !== id)
    this._recentPaths.delete(id)
    sendChannel('mt::remove-recently-used-document', id)
  }

  unload = (): void => {
    this._sequence++
    this._cancelFn?.()
    this._cancelFn = null
    this.subcommands = []
    this._recentDocuments = []
    this._recentPaths.clear()
  }

  _roots = (): string[] => this._folderState.availableRoots?.map(root => root.pathname)
    ?? (this._folderState.projectTree ? [this._folderState.projectTree.pathname] : [])

  private _getRecentDocuments = async(): Promise<RecentDocument[]> => {
    try {
      const documents = await invokeChannel('mt::get-recently-used-documents')
      return documents.filter((document) => !document.isDirectory)
    } catch {
      return []
    }
  }

  private _buildSubcommands = (): QuickOpenSubcommand[] => {
    const group = t('commandPalette.recentlyOpened')
    const items: QuickOpenSubcommand[] = []
    const seen = new Set<string>()

    const push = (pathname: string, removable: boolean): void => {
      if (!pathname || seen.has(pathname)) return
      seen.add(pathname)
      items.push({
        id: pathname,
        group,
        ...(removable ? { removable: true } : {}),
        ...this._getPath(pathname)
      })
    }

    this._recentDocuments.forEach((document) => push(document.pathname, true))
    this._editorState.tabs.forEach((tab) => {
      if (tab.pathname) push(tab.pathname, this._recentPaths.has(tab.pathname))
    })

    return items
  }

  _doSearch = (query: string): QuickOpenSubcommand[] | Promise<QuickOpenSubcommand[]> => {
    this._cancelFn = null
    const { _editorState } = this
    const sequence = this._sequence
    const rootPaths = this._roots()
    const isRootDirOpened = !!rootPaths.length
    const recentGroup = t('commandPalette.recentlyOpened')
    const fileGroup = t('commandPalette.fileResults')
    const findMatch = createPathMatcher(query)
    const recent: RankedPath[] = []
    const project: RankedPath[] = []
    const seen = new Set<string>()

    const collect = (pathname: string, removable: boolean, results: RankedPath[]): void => {
      if (!pathname || seen.has(pathname)) return
      const match = findMatch(pathname)
      if (!match) return
      seen.add(pathname)
      results.push({ pathname, removable, match })
    }

    const items = (paths: RankedPath[], group: string): QuickOpenSubcommand[] =>
      paths.map(({ pathname, removable }) => ({
        id: pathname,
        group,
        ...(removable ? { removable: true } : {}),
        ...this._getPath(pathname)
      }))

    for (const document of this._recentDocuments) collect(document.pathname, true, recent)

    for (const tab of _editorState.tabs) {
      if (tab.pathname) collect(tab.pathname, this._recentPaths.has(tab.pathname), recent)
    }
    const recentItems = items(recent.sort(compareMatches), recentGroup)

    if (!isRootDirOpened) {
      return recentItems
    }

    const rankResults = (): QuickOpenSubcommand[] => {
      if (project.length > PROJECT_RESULT_LIMIT) {
        notice.notify({
          title: this.description,
          type: 'info',
          message: t('commandPalette.fileResultsLimited', { count: PROJECT_RESULT_LIMIT })
        })
      }
      project.sort(compareMatches)
      return [...recentItems, ...items(project.slice(0, PROJECT_RESULT_LIMIT), fileGroup)]
    }

    return new Promise<QuickOpenSubcommand[]>((resolve, reject) => {
      let canceled = false
      const cancellable = this._directorySearcher.search(rootPaths, '', {
        didMatch: (result: unknown) => {
          if (canceled || sequence !== this._sequence || typeof result !== 'string') return
          collect(result, false, project)
        },
        inclusions: this._getInclusions(query)
      })

      this._cancelFn = () => {
        this._cancelFn = null
        canceled = true
        cancellable.cancel()
      }

      cancellable
        .then(() => {
          if (sequence !== this._sequence) {
            resolve([])
            return
          }
          this._cancelFn = null
          resolve(rankResults())
        })
        .catch((error: unknown) => {
          if (sequence !== this._sequence) {
            reject(new Error(''))
            return
          }
          this._cancelFn = null
          if (recentItems.length || project.length) {
            notice.notify({
              title: this.description,
              type: 'warning',
              message: t('sideBar.search.partialSearch')
            })
            resolve(rankResults())
          } else {
            reject(error)
          }
        })
    })
  }

  _getInclusions = (query: string): string[] => {
    const normalized = query.replaceAll('\\', '/')
    const explicit = normalized.includes('/') || normalized.includes('*')
    const hasExtension = hasMarkdownExtension(normalized.toLowerCase())
    const end = hasExtension ? normalized.lastIndexOf('.') : normalized.length
    const stem = normalized.slice(0, end)
    const glob = explicit ? escapeGlob(stem) : [...stem].map(escapeGlob).join('*')
    if (hasExtension) return [`*${glob}${explicit ? '' : '*'}${normalized.slice(end)}`]
    return fileUtils.MARKDOWN_INCLUSIONS.map((extension) => `*${glob}${extension}`)
  }

  _getPath = (pathname: string): { title?: string; description: string } => {
    if (this._folderState.FILE_LABEL) return { description: this._folderState.FILE_LABEL(pathname), title: pathname }
    const rootPath = this._folderState.projectTree?.pathname
    if (!rootPath || !isChildOfDirectory(rootPath, pathname)) {
      return { title: pathname, description: pathname }
    }

    const p = platformPath.relative(rootPath, pathname)
    const item: { title?: string; description: string } = { description: p }
    if (p.length > 50) {
      item.title = p
    }
    return item
  }
}

export default QuickOpenCommand
