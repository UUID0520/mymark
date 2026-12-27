import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const testPlatform = vi.hoisted(() => {
  const dirname = (p: string): string => p.split('/').slice(0, -1).join('/') || '/'
  window.marktext ??= { env: { windowId: 1 } }
  const platform = {
    path: {
      sep: '/',
      join: (...parts) => parts.join('/'),
      normalize: (p) => p,
      basename: (p) => p.split('/').pop() ?? p,
      dirname,
      isAbsolute: (p) => p.startsWith('/'),
      relative: (from, to) => to.slice(from.length + 1)
    },
    fileUtils: {
      hasMarkdownExtension: (n) => n.endsWith('.md'),
      pathExists: () => Promise.resolve(false),
      move: () => Promise.resolve(),
      outputFile: () => Promise.resolve(),
      ensureDir: () => Promise.resolve()
    },
    sendChannel: () => {},
    onEvent: () => {},
    invokeChannel: () => Promise.resolve(false)
  } satisfies TestPlatform
  window.__MT_TEST_PLATFORM__ = platform
  return platform
})

vi.mock('@/services/notification', () => ({
  default: { notify: vi.fn(), name: 'notify' }
}))

import { useProjectStore } from '@/store/project'

// #3207 / #3385 — clicking or blurring away from the inline rename/create input
// accepts the edit (like Finder / Windows Explorer) instead of discarding it.
describe('sidebar name input commit', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
    testPlatform.fileUtils.move = vi.fn().mockResolvedValue(undefined)
    testPlatform.fileUtils.outputFile = vi.fn().mockResolvedValue(undefined)
    testPlatform.fileUtils.ensureDir = vi.fn().mockResolvedValue(undefined)
    testPlatform.fileUtils.pathExists = vi.fn().mockResolvedValue(false)
  })

  it('commits an open rename with the typed name', async() => {
    const store = useProjectStore()
    store.renameCache = '/docs/notes.md'
    store.nameInputValue = 'renamed.md'

    store.COMMIT_NAME_INPUT()

    await vi.waitFor(() => expect(testPlatform.fileUtils.move).toHaveBeenCalledTimes(1))
    expect(testPlatform.fileUtils.move).toHaveBeenCalledWith('/docs/notes.md', '/docs/renamed.md')
    await vi.waitFor(() => expect(store.renameCache).toBeNull())
  })

  it('commits an open file create with the typed name', async() => {
    const store = useProjectStore()
    store.createCache = { dirname: '/docs', type: 'file' }
    store.nameInputValue = 'note'

    store.COMMIT_NAME_INPUT()

    await vi.waitFor(() => expect(testPlatform.fileUtils.outputFile).toHaveBeenCalledTimes(1))
    expect(testPlatform.fileUtils.outputFile).toHaveBeenCalledWith('/docs/note.md', '')
  })

  it('drops an empty create without touching the filesystem', () => {
    const store = useProjectStore()
    store.createCache = { dirname: '/docs', type: 'file' }
    store.nameInputValue = ''

    store.COMMIT_NAME_INPUT()

    expect(testPlatform.fileUtils.outputFile).not.toHaveBeenCalled()
    expect(testPlatform.fileUtils.ensureDir).not.toHaveBeenCalled()
    expect(store.createCache).toEqual({})
  })

  it('submits a rename only once per input session', async() => {
    const store = useProjectStore()
    store.renameCache = '/docs/notes.md'
    store.nameInputValue = 'renamed.md'

    // Two click-away events before the first move resolves must not fire twice.
    store.COMMIT_NAME_INPUT()
    store.COMMIT_NAME_INPUT()

    await vi.waitFor(() => expect(store.renameCache).toBeNull())
    expect(testPlatform.fileUtils.move).toHaveBeenCalledTimes(1)
  })

  it('submits a create only once per input session', async() => {
    const store = useProjectStore()
    store.createCache = { dirname: '/docs', type: 'file' }
    store.nameInputValue = 'note'

    store.COMMIT_NAME_INPUT()
    store.COMMIT_NAME_INPUT()

    await vi.waitFor(() => expect(testPlatform.fileUtils.outputFile).toHaveBeenCalledTimes(1))
    expect(testPlatform.fileUtils.outputFile).toHaveBeenCalledTimes(1)
  })

  it('keeps the selection on the renamed path', async() => {
    const store = useProjectStore()
    const node = { pathname: '/docs/notes.md', name: 'notes.md', id: 'f1', isFile: true }
    store.CHANGE_ACTIVE_ITEM(node)
    store.renameCache = '/docs/notes.md'
    store.nameInputValue = 'renamed.md'

    store.COMMIT_NAME_INPUT()

    await vi.waitFor(() => expect(store.activeItem.pathname).toBe('/docs/renamed.md'))
    expect(store.activeItem.name).toBe('renamed.md')
  })

  it('is a no-op when no name input is open', () => {
    const store = useProjectStore()
    store.nameInputValue = 'stale'

    store.COMMIT_NAME_INPUT()

    expect(testPlatform.fileUtils.move).not.toHaveBeenCalled()
    expect(testPlatform.fileUtils.outputFile).not.toHaveBeenCalled()
  })
})
