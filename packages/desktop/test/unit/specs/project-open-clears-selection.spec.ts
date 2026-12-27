import path from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const testPlatform = vi.hoisted(() => {
  window.marktext ??= { env: { windowId: 1 } }
  const platform = {
    path: {
      sep: '/',
      normalize: (p) => p,
      basename: (p) => p.split('/').pop() ?? p,
      dirname: (p) => p.split('/').slice(0, -1).join('/') || '/',
      isAbsolute: (p) => p.startsWith('/'),
      relative: (from, to) => to.slice(from.length + 1)
    },
    fileUtils: {
      hasMarkdownExtension: (n) => n.endsWith('.md'),
      pathExists: () => Promise.resolve(false)
    },
    sendChannel: () => {},
    onEvent: () => {}
  } satisfies TestPlatform
  window.__MT_TEST_PLATFORM__ = platform
  return platform
})

vi.mock('@/services/notification', () => ({
  default: { notify: vi.fn(), name: 'notify' }
}))

import { useProjectStore } from '@/store/project'

describe('replacing project roots resets sidebar state', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    testPlatform.path.relative = path.posix.relative
  })

  it('drops the previous project selection and input caches', () => {
    const store = useProjectStore()

    store.APPLY_ROOTS({ revision: 1, roots: [{ key: '/project-a', pathname: '/project-a', watchToken: '1', status: 'ready' }], reason: 'replace' })
    store.CHANGE_ACTIVE_ITEM({ pathname: '/project-a/notes.md', isFile: true, isDirectory: false })
    store.createCache = { dirname: '/project-a', type: 'file' }
    store.renameCache = '/project-a/notes.md'

    expect(store.activeItem.pathname).toBe('/project-a/notes.md')

    store.APPLY_ROOTS({ revision: 2, roots: [{ key: '/project-b', pathname: '/project-b', watchToken: '2', status: 'ready' }], reason: 'replace' })

    expect(store.activeItem).toEqual({})
    expect(store.createCache).toEqual({})
    expect(store.renameCache).toBeNull()
    expect(store.projectTree?.pathname).toBe('/project-b')
  })
})
