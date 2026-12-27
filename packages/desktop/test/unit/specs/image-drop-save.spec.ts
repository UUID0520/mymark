import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlatformPath, type PlatformPath } from 'common/filesystem/platformPath'

const { confirm, save, notify, file, store, preferences, pathHolder } = vi.hoisted(() => {
  const file = {
    id: 'original',
    pathname: '',
    markdown: '',
    isPendingCreation: false,
    readOnly: false,
    modeChanging: false
  }
  const save = vi.fn()
  return {
    confirm: vi.fn(),
    save,
    notify: vi.fn(),
    file,
    store: { currentFile: file, FILE_SAVE: save },
    preferences: {
      imageInsertAction: 'folder',
      imagePreferRelativeDirectory: true,
      imageRelativeDirectoryName: 'assets'
    },
    pathHolder: { current: null as PlatformPath | null }
  }
})

pathHolder.current = createPlatformPath(false)
const defaultPosixPath = createPlatformPath(false)

vi.mock('element-plus', () => ({ ElMessageBox: { confirm } }))
vi.mock('@/i18n', () => ({ t: (key: string) => key }))
vi.mock('@/platform', () => ({
  platformPath: new Proxy(
    {},
    {
      get(_target, prop) {
        const active = pathHolder.current ?? defaultPosixPath
        const value = active[prop as keyof PlatformPath]
        return typeof value === 'function' ? value.bind(active) : value
      }
    }
  )
}))
vi.mock('@/store/editor', () => ({ useEditorStore: () => store }))
vi.mock('@/store/preferences', () => ({ usePreferencesStore: () => preferences }))
vi.mock('@/services/notification', () => ({ default: { notify } }))

import { beforeImageInsert } from '@/services/imageDrop'

const beforeImageDrop = () => beforeImageInsert('drop')

describe('dropped images in a never-saved document', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(file, {
      id: 'original',
      pathname: '',
      markdown: '',
      isPendingCreation: false,
      readOnly: false,
      modeChanging: false
    })
    store.currentFile = file
    Object.assign(preferences, {
      imageInsertAction: 'folder',
      imagePreferRelativeDirectory: true,
      imageRelativeDirectoryName: 'assets'
    })
    confirm.mockResolvedValue('confirm')
    save.mockImplementation(async() => {
      file.pathname = '/notes/demo.md'
      file.isPendingCreation = false
      return { status: 'saved' }
    })
  })

  it('waits for the save choice before processing the image', async() => {
    let chooseSave!: (value: string) => void
    confirm.mockReturnValueOnce(
      new Promise((resolve) => {
        chooseSave = resolve
      })
    )
    const result = beforeImageDrop()
    expect(save).not.toHaveBeenCalled()
    expect(confirm).toHaveBeenCalledWith(
      'editor.imageDrop.saveMessage',
      'editor.imageDrop.saveTitle',
      expect.objectContaining({
        confirmButtonText: 'dialog.save',
        cancelButtonText: 'common.cancel'
      })
    )
    chooseSave('confirm')
    expect(await result).toBe(true)
    expect(file.pathname).toBe('/notes/demo.md')
    expect(save).toHaveBeenCalledOnce()
  })

  it.each(['cancel', 'close'])(
    'uses the original image action after dismissing the prompt with %s',
    async(reason) => {
      confirm.mockRejectedValueOnce(reason)
      expect(await beforeImageDrop()).toBe(true)
      expect(save).not.toHaveBeenCalled()
      expect(file.pathname).toBe('')
      expect(notify).not.toHaveBeenCalled()
    }
  )

  it('continues with the original action when the native save dialog is canceled', async() => {
    save.mockResolvedValueOnce({ status: 'canceled' })
    expect(await beforeImageDrop()).toBe(true)
    expect(file.pathname).toBe('')
    expect(notify).not.toHaveBeenCalled()
  })

  it('stops on a failed save instead of treating it as cancellation', async() => {
    save.mockResolvedValueOnce({ status: 'failed' })
    expect(await beforeImageDrop()).toBe(false)
  })

  it('stops a drop when saving a document with an explicit image folder is canceled', async() => {
    file.markdown = '---\ntypora-copy-images-to: notebook.assets\n---\n'
    preferences.imageInsertAction = 'upload'
    save.mockResolvedValueOnce({ status: 'canceled' })

    expect(await beforeImageDrop()).toBe(false)
    expect(confirm).toHaveBeenCalledWith(
      'editor.imageDrop.saveDocumentFolderMessage',
      'editor.imageDrop.saveTitle',
      expect.anything()
    )
    expect(await beforeImageDrop()).toBe(true)
    expect(file.pathname).toBe('/notes/demo.md')
  })

  it('prompts for a CLI buffer that has a path but has not been created', async() => {
    Object.assign(file, { pathname: '/notes/new.md', isPendingCreation: true })
    await beforeImageDrop()
    expect(confirm).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledOnce()
  })

  it.each(['folder', 'upload', 'path'])(
    'keeps existing %s behavior when a prompt is unnecessary',
    async(mode) => {
      preferences.imageInsertAction = mode
      if (mode === 'folder') file.pathname = '/notes/existing.md'
      expect(beforeImageDrop()).toBeUndefined()
      expect(confirm).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
    }
  )

  it('keeps the global-directory behavior when relative directories are disabled', async() => {
    preferences.imagePreferRelativeDirectory = false
    expect(beforeImageDrop()).toBeUndefined()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('requires a saved filename before pasting in filename-assets mode', async() => {
    preferences.imageInsertAction = 'path'
    preferences.imageRelativeDirectoryName = 'filename-assets'
    confirm.mockRejectedValueOnce('cancel')
    expect(await beforeImageInsert('paste')).toBe(false)
    expect(confirm).toHaveBeenCalledWith(
      'editor.imageDrop.saveFilenameAssetsMessage', 'editor.imageDrop.saveTitle', expect.anything()
    )
    expect(save).not.toHaveBeenCalled()

    save.mockResolvedValueOnce({ status: 'canceled' })
    expect(await beforeImageInsert('paste')).toBe(false)
    expect(await beforeImageInsert('paste')).toBe(true)
    expect(file.pathname).toBe('/notes/demo.md')
    expect(beforeImageInsert('paste')).toBeUndefined()
  })

  it('does not save or insert into a different tab after the prompt', async() => {
    confirm.mockImplementationOnce(async() => {
      store.currentFile = { ...file, id: 'other' }
      return 'confirm'
    })
    expect(await beforeImageDrop()).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('stops if the document changes while saving', async() => {
    save.mockImplementationOnce(async() => {
      store.currentFile = { ...file, id: 'other' }
      return { status: 'saved' }
    })
    expect(await beforeImageDrop()).toBe(false)
  })

  it('ignores another drop while a save choice is pending', async() => {
    let chooseSave!: (value: string) => void
    confirm.mockReturnValueOnce(
      new Promise((resolve) => {
        chooseSave = resolve
      })
    )
    const first = beforeImageDrop()
    expect(await beforeImageDrop()).toBe(false)
    expect(confirm).toHaveBeenCalledOnce()
    chooseSave('confirm')
    await first
  })

  it('reports unexpected save errors and allows another attempt', async() => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      save.mockRejectedValueOnce(new Error('IPC failed'))
      expect(await beforeImageDrop()).toBe(false)
      expect(notify).toHaveBeenCalledWith({ title: 'editor.imageDrop.failed', type: 'error' })
      expect(await beforeImageDrop()).toBe(true)
    } finally {
      log.mockRestore()
    }
  })
})

describe('dropped images with Windows document paths', () => {
  beforeEach(() => {
    pathHolder.current = createPlatformPath(true)
    vi.clearAllMocks()
    Object.assign(file, {
      id: 'original',
      pathname: '',
      markdown: '',
      isPendingCreation: false,
      readOnly: false,
      modeChanging: false
    })
    store.currentFile = file
    Object.assign(preferences, {
      imageInsertAction: 'folder',
      imagePreferRelativeDirectory: true,
      imageRelativeDirectoryName: 'assets'
    })
    confirm.mockResolvedValue('confirm')
    save.mockImplementation(async() => {
      file.pathname = 'C:\\notes\\demo.md'
      file.isPendingCreation = false
      return { status: 'saved' }
    })
  })

  afterEach(() => {
    pathHolder.current = createPlatformPath(false)
  })

  it('requires saving an unsaved document folder override even when global action is upload', async() => {
    preferences.imageInsertAction = 'upload'
    file.markdown = '---\ntypora-copy-images-to: notebook.assets\n---\n'

    confirm.mockRejectedValueOnce('cancel')
    expect(await beforeImageDrop()).toBe(false)
    expect(confirm).toHaveBeenCalledWith(
      'editor.imageDrop.saveDocumentFolderMessage',
      'editor.imageDrop.saveTitle',
      expect.anything()
    )
    expect(save).not.toHaveBeenCalled()

    expect(await beforeImageDrop()).toBe(true)
    expect(file.pathname).toBe('C:\\notes\\demo.md')

    // Once saved to a Windows drive path, subsequent drops never prompt again.
    confirm.mockClear()
    save.mockClear()
    expect(await beforeImageDrop()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('falls back to the global action when saving a global-relative drop is dismissed on Windows', async() => {
    preferences.imageInsertAction = 'folder'
    preferences.imagePreferRelativeDirectory = true
    file.pathname = ''

    save.mockResolvedValueOnce({ status: 'canceled' })
    expect(await beforeImageDrop()).toBe(true)
    expect(file.pathname).toBe('')

    confirm.mockRejectedValueOnce('close')
    expect(await beforeImageDrop()).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })

  it.each(['folder', 'upload', 'path'])(
    'skips prompts for an already-saved Windows document with a backslash folder override (%s mode)',
    async(mode) => {
      preferences.imageInsertAction = mode
      file.pathname = 'D:\\文档\\demo.md'
      file.markdown = '---\ntypora-copy-images-to: .\\图片\\assets\n---\n'

      expect(await beforeImageDrop()).toBe(true)
      expect(confirm).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
    }
  )

  it('lets a saved invalid folder override reach the image action for specific error reporting', async() => {
    file.pathname = 'C:\\notes\\demo.md'
    file.markdown = '---\ntypora-copy-images-to: https://example.com/assets\n---\n'

    expect(await beforeImageDrop()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()

    file.readOnly = true
    expect(await beforeImageDrop()).toBe(false)
  })
})
