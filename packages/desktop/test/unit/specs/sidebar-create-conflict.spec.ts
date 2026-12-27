import type * as FileSystemModule from '@/util/fileSystem'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const testPlatform = vi.hoisted(() => {
  const platform = {
    path: { sep: '/', normalize: (p) => p, basename: (p) => p, dirname: (p) => p },
    fileUtils: {
      hasMarkdownExtension: (n: string) => n.endsWith('.md'),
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

// Spy on the actual filesystem create so we can assert it never runs on a conflict.
vi.mock('@/util/fileSystem', async(orig) => {
  const actual = await orig<typeof FileSystemModule>()
  return { ...actual, create: vi.fn(() => Promise.resolve()) }
})

import { useProjectStore } from '@/store/project'
import { create } from '@/util/fileSystem'
import notice from '@/services/notification'

describe('CREATE_FILE_DIRECTORY — name conflict guard (#1946)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('does not create (overwrite) when a file with the same name exists; notifies instead', async() => {
    testPlatform.fileUtils.pathExists = vi.fn(() => Promise.resolve(true))
    const store = useProjectStore()
    store.createCache = { dirname: '/docs', type: 'file' }

    await store.CREATE_FILE_DIRECTORY('notes')

    expect(create).not.toHaveBeenCalled()
    expect(notice.notify).toHaveBeenCalledTimes(1)
  })

  it('creates the file when there is no conflict', async() => {
    testPlatform.fileUtils.pathExists = vi.fn(() => Promise.resolve(false))
    const store = useProjectStore()
    store.createCache = { dirname: '/docs', type: 'file' }

    await store.CREATE_FILE_DIRECTORY('fresh')

    expect(create).toHaveBeenCalledWith('/docs/fresh.md', 'file')
    expect(notice.notify).not.toHaveBeenCalled()
  })
})
