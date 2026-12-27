import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'

describe('renderer i18n language loading', () => {
  let loadTranslations: Mock

  beforeEach(() => {
    vi.resetModules()
    loadTranslations = vi.fn(async(locale: string) => ({
      locale,
      menu: {
        file: {
          file: 'File'
        }
      }
    }))
    window.__MT_TEST_PLATFORM__ = { i18nAPI: { loadTranslations } }
  })

  afterEach(() => {
    delete window.__MT_TEST_PLATFORM__
  })

  it('does not reload the default English locale', async() => {
    const { setLanguage, getCurrentLanguage } = await import('../../../src/renderer/src/i18n')

    await setLanguage('en')

    expect(loadTranslations).not.toHaveBeenCalled()
    expect(getCurrentLanguage()).to.equal('en')
  })

  it('loads an unavailable locale only once', async() => {
    const { setLanguage } = await import('../../../src/renderer/src/i18n')

    await setLanguage('zh-CN')
    await setLanguage('zh-CN')

    expect(loadTranslations).toHaveBeenCalledTimes(1)
    expect(loadTranslations).toHaveBeenCalledWith('zh-CN')
  })
})

// Issue #4046: malformed translation with nested placeholders must degrade to
// raw text, never throw a vue-i18n SyntaxError.
describe('renderer i18n malformed-message resilience (issue #4046)', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  interface TestComposer {
    setLocaleMessage: (locale: string, message: Record<string, unknown>) => void
    locale: { value: string }
    t: (key: string, named?: Record<string, unknown>) => string
  }

  it('does not throw when a registered message contains a nested placeholder', async() => {
    const { i18n } = await import('../../../src/renderer/src/i18n')
    const composer = i18n.global as unknown as TestComposer

    composer.setLocaleMessage('xx', { export: { failed: 'Failed {{type}} export' } })
    composer.locale.value = 'xx'

    expect(() => composer.t('export.failed', { type: 'PDF' })).not.toThrow()
    expect(composer.t('export.failed', { type: 'PDF' })).toBe('Failed {{type}} export')
  })

  it('still interpolates well-formed messages', async() => {
    const { i18n } = await import('../../../src/renderer/src/i18n')
    const composer = i18n.global as unknown as TestComposer

    composer.setLocaleMessage('xx', { greeting: 'Hello {name}' })
    composer.locale.value = 'xx'

    expect(composer.t('greeting', { name: 'World' })).toBe('Hello World')
  })
})

describe('language notification after lazy translation loading', () => {
  afterEach(() => {
    delete window.__MT_TEST_PLATFORM__
    vi.restoreAllMocks()
  })

  it(
    'waits for translations before broadcasting the new language',
    async() => {
      vi.resetModules()
      let finish!: (translation: Record<string, unknown>) => void
      const handlers = new Map<string, (_event: unknown, ...args: unknown[]) => void>()
      window.__MT_TEST_PLATFORM__ = {
        i18nAPI: {
          loadTranslations: vi.fn(
            () =>
              new Promise<Record<string, unknown>>((resolve) => {
                finish = resolve
              })
          )
        },
        onEvent: (name, handler) => handlers.set(name, handler),
        invokeChannel: vi.fn(async() => 'en')
      }
      const { getCurrentLanguage, t } = await import('../../../src/renderer/src/i18n')
      const { default: bus } = await import('../../../src/renderer/src/bus')
      const notify = vi.spyOn(bus, 'emit')
      const handler = handlers.get('language-changed')
      if (!handler) throw new Error('Missing language-changed handler')
      const pending = handler(undefined, 'zh-CN')
      expect(getCurrentLanguage()).toBe('en')
      expect(notify).not.toHaveBeenCalled()
      finish({ commands: { file: { quickOpen: '快速打开' } } })
      await pending
      expect(t('commands.file.quickOpen')).toBe('快速打开')
      expect(notify).toHaveBeenCalledWith('language-changed', 'zh-CN')
    }
  )
})
