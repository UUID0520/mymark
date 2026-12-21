import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildThemeModeTogglePatch } from 'common/theme'

vi.hoisted(() => {
  const w = globalThis as unknown as {
    window?: {
      path?: { sep: string; dirname: (p: string) => string }
      marktext?: { env: { windowId: number } }
      desktop?: {
        clipboard: { writeText: (s: string) => void }
        ipcRenderer: { send: (...a: unknown[]) => void; on: (...a: unknown[]) => void }
      }
    }
  }
  w.window ??= {}
  w.window.path ??= { sep: '/', dirname: (p: string) => p }
  w.window.marktext ??= { env: { windowId: 1 } }
  w.window.desktop ??= {
    clipboard: { writeText: () => {} },
    ipcRenderer: { send: () => {}, on: () => {} }
  }
})

vi.mock('@/services/notification', () => ({ default: { notify: vi.fn(), name: 'notify' } }))
vi.mock('@/i18n', () => ({ t: (key: string) => key }))

const { useEditorStore } = await import('@/store/editor')
const { useLayoutStore } = await import('@/store/layout')
const { default: TabNotifications } = await import('@/components/editorWithTabs/notifications.vue')

const __dirname = dirname(fileURLToPath(import.meta.url))
const NOTIFICATIONS_VUE_PATH = resolve(
  __dirname,
  '../../../src/renderer/src/components/editorWithTabs/notifications.vue'
)

describe('buildThemeModeTogglePatch', () => {
  it('switches from default light theme to dark and disables followSystemTheme', () => {
    expect(
      buildThemeModeTogglePatch({
        theme: 'light',
        followSystemTheme: true,
        lightModeTheme: 'light',
        darkModeTheme: 'dark'
      })
    ).toEqual({
      theme: 'dark',
      followSystemTheme: false
    })
  })

  it('switches from default dark theme to light without clearing false followSystemTheme', () => {
    expect(
      buildThemeModeTogglePatch({
        theme: 'dark',
        followSystemTheme: false,
        lightModeTheme: 'light',
        darkModeTheme: 'dark'
      })
    ).toEqual({
      theme: 'light'
    })
  })

  it('persists custom light theme and restores it when toggling back from dark', () => {
    const toDark = buildThemeModeTogglePatch({
      theme: 'ulysses',
      followSystemTheme: false,
      lightModeTheme: 'light',
      darkModeTheme: 'tokyo-night'
    })
    expect(toDark).toEqual({
      theme: 'tokyo-night',
      lightModeTheme: 'ulysses'
    })

    const backToLight = buildThemeModeTogglePatch({
      theme: toDark.theme ?? '',
      followSystemTheme: false,
      lightModeTheme: toDark.lightModeTheme ?? '',
      darkModeTheme: 'tokyo-night'
    })
    expect(backToLight).toEqual({
      theme: 'ulysses'
    })
  })

  it('persists custom dark theme and restores it when toggling back from light', () => {
    const toLight = buildThemeModeTogglePatch({
      theme: 'dracula',
      followSystemTheme: false,
      lightModeTheme: 'ayu-light',
      darkModeTheme: 'dark'
    })
    expect(toLight).toEqual({
      theme: 'ayu-light',
      darkModeTheme: 'dracula'
    })

    const backToDark = buildThemeModeTogglePatch({
      theme: toLight.theme ?? '',
      followSystemTheme: false,
      lightModeTheme: 'ayu-light',
      darkModeTheme: toLight.darkModeTheme ?? ''
    })
    expect(backToDark).toEqual({
      theme: 'dracula'
    })
  })

  it('falls back to default dark/light when stored mode themes have mismatched polarity', () => {
    expect(
      buildThemeModeTogglePatch({
        theme: 'light',
        followSystemTheme: false,
        lightModeTheme: 'light',
        darkModeTheme: 'light'
      })
    ).toEqual({
      theme: 'dark'
    })

    expect(
      buildThemeModeTogglePatch({
        theme: 'dark',
        followSystemTheme: false,
        lightModeTheme: 'dark',
        darkModeTheme: 'dark'
      })
    ).toEqual({
      theme: 'light'
    })
  })
})

describe('editor notifications banner confirm button', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders confirm-button with common.ok and dispatches action(true)/action(false)', async() => {
    const action = vi.fn()
    const editorStore = useEditorStore()
    useLayoutStore()
    editorStore.currentFile = {
      id: 'tab-1',
      notifications: [
        { msg: 'File changed on disk', showConfirm: true, style: 'primary', action },
        { msg: 'Second notice', showConfirm: true, style: 'primary', action }
      ]
    } as never

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(TabNotifications)
    app.mount(host)
    await nextTick()

    const confirmBtn = host.querySelector<HTMLButtonElement>('.confirm-button')
    expect(confirmBtn).not.toBeNull()
    expect(confirmBtn?.textContent?.trim()).toBe('common.ok')
    confirmBtn?.click()
    await nextTick()
    expect(action).toHaveBeenCalledWith(true)

    const closeBtn = host.querySelector<HTMLButtonElement>('.close-button')
    expect(closeBtn).not.toBeNull()
    closeBtn?.click()
    await nextTick()
    expect(action).toHaveBeenCalledWith(false)

    app.unmount()
    host.remove()
  })

  it('keeps the confirm button on a single line with automatic width', () => {
    const source = readFileSync(NOTIFICATIONS_VUE_PATH, 'utf8')
    const inlineRule = source.match(/&\s*\.inline-button\s*\{([^}]*)\}/)?.[1] ?? ''
    const confirmRule = source.match(/&\s*\.confirm-button\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(inlineRule).toContain('white-space: nowrap;')
    expect(inlineRule).not.toMatch(/(?<!-)width:\s*24px\s*;/)
    expect(confirmRule).toContain('width: auto;')
  })
})
