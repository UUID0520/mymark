import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import {
  formatAccelerator,
  formatMenuLabel
} from '@/components/webMenu/formatAccelerator'
import {
  closeWebMenu,
  isWebMenuOpenFor,
  openWebMenu,
  webMenuState
} from '@/components/webMenu/menuStore'
import WebContextMenu from '@/components/webMenu/WebContextMenu.vue'
import { popupContextMenu } from '@/contextMenu/popupMenu'

const mountMenu = () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(WebContextMenu)
  app.mount(host)
  return {
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

const getPanels = (): NodeListOf<HTMLElement> =>
  document.body.querySelectorAll<HTMLElement>('.web-menu-panel')

const getPanel = (depth = 0): HTMLElement => {
  const panel = document.body.querySelector<HTMLElement>(`.web-menu-panel[data-depth="${depth}"]`)
  if (!panel) {
    throw new Error(`Expected menu panel at depth ${depth}`)
  }
  return panel
}

describe('formatMenuLabel', () => {
  it('strips Windows mnemonic markers without breaking normal parentheses or escaped ampersands', () => {
    expect(formatMenuLabel('主题(&T)')).toBe('主题')
    expect(formatMenuLabel('文件 (&F)')).toBe('文件')
    expect(formatMenuLabel('&File')).toBe('File')
    expect(formatMenuLabel('Save &As...')).toBe('Save As...')
    expect(formatMenuLabel('Copy && Paste')).toBe('Copy & Paste')
    expect(formatMenuLabel('Export (PDF)')).toBe('Export (PDF)')
    expect(formatMenuLabel('A & B')).toBe('A & B')
  })
})

describe('formatAccelerator', () => {
  it('formats shortcuts for Windows/Linux and macOS', () => {
    expect(formatAccelerator(undefined, false)).toBe('')
    expect(formatAccelerator('CommandOrControl+Shift+O', false)).toBe('Ctrl+Shift+O')
    expect(formatAccelerator('CommandOrControl+Shift+O', true)).toBe('⌘⇧O')
    expect(formatAccelerator('CmdOrCtrl+Comma', false)).toBe('Ctrl+,')
    expect(formatAccelerator('CmdOrCtrl+Comma', true)).toBe('⌘,')
    expect(formatAccelerator('Cmd+Equal', true)).toBe('⌘=')
    expect(formatAccelerator('Control+Minus', false)).toBe('Ctrl+-')
    expect(formatAccelerator('Alt+Backquote', false)).toBe('Alt+`')
    expect(formatAccelerator('Ctrl+Space', false)).toBe('Ctrl+Space')
    expect(formatAccelerator('Ctrl++', false)).toBe('Ctrl++')
  })
})

describe('menuStore', () => {
  afterEach(() => {
    closeWebMenu()
  })

  it('filters hidden items and collapses leading, duplicate, and trailing separators', () => {
    openWebMenu(
      [
        { type: 'separator' },
        { id: 'hidden', label: 'Hidden', visible: false },
        { type: 'separator' },
        { id: 'first', label: 'First' },
        { type: 'separator' },
        { type: 'separator' },
        {
          id: 'sub',
          label: 'Sub',
          type: 'submenu',
          submenu: [
            { type: 'separator' },
            { id: 'child', label: 'Child' },
            { type: 'separator' }
          ]
        },
        { type: 'separator' }
      ],
      { x: 10, y: 20 },
      { sourceKey: 'app-menu' }
    )

    expect(webMenuState.open).toBe(true)
    expect(isWebMenuOpenFor('app-menu')).toBe(true)
    expect(isWebMenuOpenFor('other')).toBe(false)
    expect(webMenuState.items.map((i) => i.id ?? i.type)).toEqual([
      'first',
      'separator',
      'sub'
    ])
    expect(webMenuState.items[2]?.submenu?.map((i) => i.id)).toEqual(['child'])
  })

  it('calls onClose exactly once on close or replacement', () => {
    const firstClose = vi.fn()
    const secondClose = vi.fn()

    openWebMenu([{ id: 'a', label: 'A' }], { x: 0, y: 0 }, { onClose: firstClose })
    openWebMenu([{ id: 'b', label: 'B' }], { x: 5, y: 5 }, { onClose: secondClose })
    expect(firstClose).toHaveBeenCalledTimes(1)
    expect(secondClose).not.toHaveBeenCalled()

    closeWebMenu()
    closeWebMenu()
    expect(secondClose).toHaveBeenCalledTimes(1)
  })
})

describe('popupContextMenu', () => {
  afterEach(() => {
    closeWebMenu()
  })

  it('invokes matching click handler with payload for nested submenus and clears handlers on close', async() => {
    const topClick = vi.fn()
    const nestedClick = vi.fn()
    const payload = { tabId: 'tab-42' }

    popupContextMenu(
      [
        { id: 'top', label: 'Top', click: topClick },
        { type: 'separator' },
        {
          id: 'group',
          label: 'Group',
          type: 'submenu',
          submenu: [{ id: 'nested', label: 'Nested', click: nestedClick }]
        }
      ],
      { x: 12, y: 24 },
      payload
    )

    const wrapper = mountMenu()
    await nextTick()

    const groupItem = getPanel(0).querySelectorAll<HTMLElement>('[role="menuitem"]')[1]
    expect(groupItem).toBeDefined()
    groupItem?.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()

    const nestedItem = getPanel(1).querySelector<HTMLElement>('[role="menuitem"]')
    expect(nestedItem).not.toBeNull()
    nestedItem?.click()
    await nextTick()

    expect(nestedClick).toHaveBeenCalledWith(payload)
    expect(topClick).not.toHaveBeenCalled()
    expect(webMenuState.open).toBe(false)

    // Reopening with no handlers should not retain stale callbacks.
    popupContextMenu([{ id: 'empty', label: 'Empty' }], { x: 0, y: 0 }, payload)
    await nextTick()
    getPanel(0).querySelector<HTMLElement>('[role="menuitem"]')?.click()
    await nextTick()
    expect(nestedClick).toHaveBeenCalledTimes(1)

    wrapper.unmount()
  })
})

describe('WebContextMenu.vue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    closeWebMenu()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('anchors an upward menu above its trigger and limits the panel to the available height', async() => {
    const wrapper = mountMenu()
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)

    try {
      openWebMenu([{ id: 'file.new-tab', label: 'New Tab' }], { x: 50, y: 320 }, { placement: 'top' })
      await nextTick()
      await nextTick()
      await nextTick()

      const panel = getPanel()
      expect(panel.style.top).toBe('220px')
      expect(panel.style.maxHeight).toBe('312px')
    } finally {
      height.mockRestore()
      wrapper.unmount()
    }
  })

  it('omits check column when no checkable items exist and renders shortcuts and headers', async() => {
    const wrapper = mountMenu()
    openWebMenu(
      [
        { id: 'theme.header.light', label: 'Light Themes', header: true },
        { id: 'edit.cut', label: 'Cut(&T)', accelerator: 'CommandOrControl+X' },
        { id: 'edit.copy', label: 'Copy', accelerator: 'CommandOrControl+C', enabled: false }
      ],
      { x: 100, y: 100 }
    )
    await nextTick()

    const panel = getPanel(0)
    expect(panel.querySelector('.web-menu-header')?.textContent?.trim()).toBe('Light Themes')
    expect(panel.querySelector('.web-menu-check')).toBeNull()

    const items = panel.querySelectorAll<HTMLElement>('[role="menuitem"]')
    expect(items).toHaveLength(2)
    expect(items[0]?.querySelector('.web-menu-label')?.textContent).toBe('Cut')
    expect(items[0]?.querySelector('.web-menu-shortcut')?.textContent).toBe(
      process.platform === 'darwin' ? '⌘X' : 'Ctrl+X'
    )
    expect(items[1]?.getAttribute('aria-disabled')).toBe('true')

    wrapper.unmount()
  })

  it('reserves check column when checkable items exist', async() => {
    const wrapper = mountMenu()
    openWebMenu(
      [
        { id: 'opt1', label: 'Source Mode', type: 'checkbox', checked: true },
        { id: 'opt2', label: 'Light', type: 'radio', checked: true },
        { id: 'opt3', label: 'Dark', type: 'radio', checked: false }
      ],
      { x: 10, y: 10 }
    )
    await nextTick()

    const panel = getPanel(0)
    expect(panel.querySelectorAll('.web-menu-check')).toHaveLength(3)
    expect(panel.querySelector('.web-menu-check-icon')).not.toBeNull()
    expect(panel.querySelectorAll('.web-menu-radio-dot')).toHaveLength(1)
    expect(
      panel.querySelector('[role="menuitemcheckbox"]')?.getAttribute('aria-checked')
    ).toBe('true')
    const radios = panel.querySelectorAll('[role="menuitemradio"]')
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true')
    expect(radios[1]?.getAttribute('aria-checked')).toBe('false')

    wrapper.unmount()
  })

  it('preserves editor focus with mousedown.prevent and invokes onSelect on click', async() => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    const wrapper = mountMenu()

    openWebMenu(
      [{ id: 'cm.copy', label: 'Copy' }],
      { x: 20, y: 30 },
      { onSelect, onClose }
    )
    await nextTick()

    const item = getPanel(0).querySelector<HTMLElement>('[role="menuitem"]')
    expect(item).not.toBeNull()
    const downEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    item?.dispatchEvent(downEvent)
    expect(downEvent.defaultPrevented).toBe(true)

    item?.click()
    await nextTick()

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0]?.[0]?.id).toBe('cm.copy')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(getPanels()).toHaveLength(0)

    wrapper.unmount()
  })

  it('supports submenu hover grace delay and keyboard navigation including Escape', async() => {
    const onSelect = vi.fn()
    const wrapper = mountMenu()

    openWebMenu(
      [
        { id: 'theme.header.main', label: 'Section', header: true },
        { id: 'first', label: 'First' },
        { type: 'separator' },
        {
          id: 'more',
          label: 'More',
          type: 'submenu',
          submenu: [
            { id: 'sub-disabled', label: 'Disabled', enabled: false },
            { id: 'sub-action', label: 'Sub Action' }
          ]
        }
      ],
      { x: 40, y: 40 },
      { onSelect }
    )
    await nextTick()

    // ArrowDown skips header to 'First', then skips separator to 'More'.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(getPanel(0).querySelectorAll('[role="menuitem"]')[0]?.classList.contains('is-active')).toBe(
      true
    )

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    const moreItem = getPanel(0).querySelectorAll<HTMLElement>('[role="menuitem"]')[1]
    expect(moreItem?.classList.contains('is-active')).toBe(true)

    // ArrowRight opens submenu and highlights first enabled child ('Sub Action').
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(getPanels()).toHaveLength(2)
    expect(getPanel(1).querySelectorAll('[role="menuitem"]')[1]?.classList.contains('is-active')).toBe(
      true
    )

    // Hovering a sibling keeps submenu open until grace period elapses.
    getPanel(0).querySelectorAll<HTMLElement>('[role="menuitem"]')[0]?.dispatchEvent(
      new MouseEvent('mouseenter')
    )
    await nextTick()
    expect(getPanels()).toHaveLength(2)

    // Entering the submenu cancels the close timer.
    getPanel(1).dispatchEvent(new MouseEvent('mouseenter'))
    vi.advanceTimersByTime(200)
    await nextTick()
    expect(getPanels()).toHaveLength(2)

    // First Escape closes only the submenu; second closes the whole menu.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(getPanels()).toHaveLength(1)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(getPanels()).toHaveLength(0)
    expect(onSelect).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('ignores outside mousedown on anchorEl so trigger buttons can toggle cleanly', async() => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    const wrapper = mountMenu()

    openWebMenu([{ id: 'a', label: 'A' }], { x: 10, y: 10 }, { anchorEl: anchor })
    await nextTick()

    anchor.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await nextTick()
    expect(webMenuState.open).toBe(true)

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await nextTick()
    expect(webMenuState.open).toBe(false)

    wrapper.unmount()
  })

  it('clamps tall panels using offsetHeight rather than scaled bounding rect', async() => {
    const originalInnerHeight = window.innerHeight
    const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    const originalGetBCR = HTMLElement.prototype.getBoundingClientRect
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        return this.classList.contains('web-menu-panel') ? 704 : 0
      }
    })
    HTMLElement.prototype.getBoundingClientRect = function() {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 200,
        bottom: 682,
        width: 200,
        height: 682,
        toJSON: () => ({})
      }
    }
    const wrapper = mountMenu()
    try {
      openWebMenu([{ id: 'a', label: 'A' }], { x: 10, y: 40 })
      await nextTick()
      await nextTick()
      await nextTick()
      const panel = getPanel(0)
      expect(panel.style.top).toBe('8px')
    } finally {
      wrapper.unmount()
      HTMLElement.prototype.getBoundingClientRect = originalGetBCR
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight })
      if (originalOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalOffsetHeight)
      }
    }
  })
})
