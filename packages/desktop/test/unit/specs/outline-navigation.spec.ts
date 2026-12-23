import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { ElInput, ElTree } from 'element-plus'

vi.mock('@/services/notification', () => ({ default: { notify: vi.fn() } }))

import bus from '@/bus'
import Toc from '@/components/sideBar/toc.vue'
import { useEditorStore } from '@/store/editor'
import { createDocumentState } from '@/store/help'

let app: App | undefined
afterEach(() => {
  app?.unmount()
  document.body.replaceChildren()
})

it('finds nested headings by keyboard and keeps the saved collapse state in the tree', async() => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const editor = useEditorStore()
  editor.currentFile = createDocumentState({}, 'outline')
  editor.currentFile.tocCollapsedKeys = ['["guide",0]']
  editor.UPDATE_TOC([
    { lvl: 1, content: 'Guide', slug: 'guide-slug', githubSlug: 'guide' },
    { lvl: 2, content: 'Install online', slug: 'online-slug', githubSlug: 'install-online' },
    { lvl: 2, content: 'Install offline', slug: 'offline-slug', githubSlug: 'install-offline' },
    { lvl: 1, content: 'Appendix', slug: 'appendix-slug', githubSlug: 'appendix' }
  ])
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp(Toc)
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false }))
  app.component('ElInput', ElInput)
  app.component('ElTree', ElTree)
  app.mount(root)
  await nextTick()
  const input = root.querySelector('input')
  if (!input) throw new Error('The heading filter was not rendered')
  const setQuery = async(value: string) => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }
  const labels = () =>
    Array.from(root.querySelectorAll('.el-tree-node__label'), item => item.textContent)
  const navigate = vi.fn()
  bus.on('scroll-to-header', navigate)
  try {
    await setQuery('INSTALL')
    expect(labels()).toEqual(['Install online', 'Install offline'])
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown', code: 'ArrowDown', bubbles: true
    }))
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', bubbles: true
    }))
    expect(navigate).toHaveBeenCalledWith('offline-slug')

    await setQuery('')
    const flat = root.querySelector<HTMLButtonElement>('[aria-pressed]')
    flat?.click()
    await nextTick()
    expect(labels()).toEqual(['Guide', 'Install online', 'Install offline', 'Appendix'])
    flat?.click()
    await nextTick()
    expect(root.querySelector('.el-tree-node')?.getAttribute('aria-expanded')).toBe('false')
    expect(editor.currentFile.tocCollapsedKeys).toEqual(['["guide",0]'])
  } finally {
    bus.off('scroll-to-header', navigate)
  }
})
