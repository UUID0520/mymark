import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import DraftRecovery from '@/components/draftRecovery/index.vue'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@/platform', () => ({ invokeChannel: invoke }))

const first = {
  title: '周报.md',
  path: '/docs/周报.md',
  updatedAtMs: 12000,
  key: { documentId: 'a', windowId: 'w', hash: '1' }
}
const second = {
  title: 'Untitled-2',
  path: null,
  updatedAtMs: 2000,
  key: { documentId: 'b', windowId: 'w', hash: '2' }
}
let app: App

function element<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const match = root.querySelector<T>(selector)
  if (!match) throw new Error(`Missing element ${selector}`)
  return match
}

async function render() {
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp(DraftRecovery)
  app.use(createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false }))
  app.component('ElDialog', { template: '<section><slot/><slot name="footer"/></section>' })
  app.mount(root)
  await vi.waitFor(() => expect(root.querySelector('input')).toBeTruthy())
  return root
}

afterEach(() => {
  app.unmount()
  invoke.mockReset()
  document.body.replaceChildren()
})

it('filters across file and untitled drafts, ignoring an older preview that arrives late', async() => {
  let finish!: (s: string) => void
  const slow = new Promise<string>((resolve) => {
    finish = resolve
  })
  invoke
    .mockResolvedValueOnce([first, second])
    .mockReturnValueOnce(slow)
    .mockResolvedValueOnce('<b>plain text</b>')
  const root = await render()
  await vi.waitFor(() => expect(root.textContent).toContain('周报.md'))
  const input = element<HTMLInputElement>(root, 'input')
  input.value = 'untitled'
  input.dispatchEvent(new Event('input'))
  await vi.waitFor(() => expect(root.querySelector('pre')?.textContent).toBe('<b>plain text</b>'))
  finish('stale contents')
  await nextTick()
  await nextTick()
  expect(root.querySelector('pre b')).toBeNull()
  expect(root.textContent).not.toContain('周报.md')
  expect(root.querySelector('pre')?.textContent).toBe('<b>plain text</b>')
})

it('keeps the preview on a cancelled save and opens only the selected recovery key as a copy', async() => {
  invoke
    .mockResolvedValueOnce([first])
    .mockResolvedValueOnce('unsaved')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(true)
  const root = await render()
  await vi.waitFor(() => expect(root.querySelector('pre')?.textContent).toBe('unsaved'))
  element(root, '[data-action="save"]').click()
  await nextTick()
  await nextTick()
  expect(root.querySelector('pre')?.textContent).toBe('unsaved')
  element(root, '[data-action="open"]').click()
  await vi.waitFor(() =>
    expect(invoke.mock.calls.slice(2)).toEqual([
      ['mt::drafts::save-copy', first.key],
      ['mt::drafts::open-copy', first.key]
    ])
  )
})
