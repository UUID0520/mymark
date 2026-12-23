import { reactive } from 'vue'
import type { MenuPopupPosition, MenuTemplate, MenuTemplateItem } from '@shared/types/menu'

export interface OpenWebMenuOptions {
  sourceKey?: string
  anchorEl?: HTMLElement | null
  placement?: 'top' | 'bottom'
  minWidth?: number
  onSelect?: (item: MenuTemplateItem) => void
  onClose?: () => void
}

export interface WebMenuState {
  open: boolean
  sessionId: number
  items: MenuTemplate
  position: MenuPopupPosition
  sourceKey: string | null
  anchorEl: HTMLElement | null
  placement: 'top' | 'bottom'
  minWidth: number
}

export const isMenuHeaderItem = (item: MenuTemplateItem): boolean =>
  item.header === true || (typeof item.id === 'string' && item.id.startsWith('theme.header.'))

export const hasMenuSubmenu = (item: MenuTemplateItem): boolean =>
  Array.isArray(item.submenu) && item.submenu.length > 0

export const normalizeMenuItems = (items: MenuTemplate): MenuTemplate => {
  const out: MenuTemplateItem[] = []
  for (const item of items) {
    if (!item || item.visible === false) continue
    if (item.type === 'separator') {
      const prev = out[out.length - 1]
      if (!prev || prev.type === 'separator') continue
      out.push(item)
      continue
    }
    if (Array.isArray(item.submenu)) {
      out.push({
        ...item,
        submenu: normalizeMenuItems(item.submenu)
      })
    } else {
      out.push(item)
    }
  }
  while (out.length > 0 && out[out.length - 1]?.type === 'separator') {
    out.pop()
  }
  return out
}

export const webMenuState = reactive<WebMenuState>({
  open: false,
  sessionId: 0,
  items: [],
  position: { x: 0, y: 0 },
  sourceKey: null,
  anchorEl: null,
  placement: 'bottom',
  minWidth: 180
})

let activeOnSelect: ((item: MenuTemplateItem) => void) | null = null
let activeOnClose: (() => void) | null = null

const resetMenuState = (): {
  onSelect: ((item: MenuTemplateItem) => void) | null
  onClose: (() => void) | null
} => {
  const onSelect = activeOnSelect
  const onClose = activeOnClose
  activeOnSelect = null
  activeOnClose = null
  webMenuState.open = false
  webMenuState.items = []
  webMenuState.sourceKey = null
  webMenuState.anchorEl = null
  return { onSelect, onClose }
}

const invokeSafely = (label: string, fn: () => void): void => {
  try {
    fn()
  } catch (err) {
    console.error(`WebMenu ${label} handler failed:`, err)
  }
}

export const closeWebMenu = (): void => {
  if (!webMenuState.open && !activeOnClose && !activeOnSelect) return
  const { onClose } = resetMenuState()
  if (onClose) {
    invokeSafely('onClose', onClose)
  }
}

export const selectWebMenuItem = (item: MenuTemplateItem): void => {
  if (!webMenuState.open) return
  // Capture callbacks before resetting so onSelect can read session state (e.g. popupMenu
  // handler maps cleared in onClose) and may even open a replacement menu synchronously.
  const { onSelect, onClose } = resetMenuState()
  if (onSelect) {
    invokeSafely('onSelect', () => onSelect(item))
  }
  if (onClose) {
    invokeSafely('onClose', onClose)
  }
}

export const openWebMenu = (
  items: MenuTemplate,
  position: MenuPopupPosition,
  options?: OpenWebMenuOptions
): void => {
  if (webMenuState.open || activeOnClose || activeOnSelect) {
    closeWebMenu()
  }

  const normalized = normalizeMenuItems(items)
  if (normalized.length === 0) {
    if (options?.onClose) {
      invokeSafely('onClose', options.onClose)
    }
    return
  }

  activeOnSelect = options?.onSelect ?? null
  activeOnClose = options?.onClose ?? null
  webMenuState.sessionId += 1
  webMenuState.items = normalized
  webMenuState.position = { x: position.x, y: position.y }
  webMenuState.sourceKey = options?.sourceKey ?? null
  webMenuState.anchorEl = options?.anchorEl ?? null
  webMenuState.placement = options?.placement ?? 'bottom'
  webMenuState.minWidth = options?.minWidth ?? 180
  webMenuState.open = true
}

export const isWebMenuOpenFor = (sourceKey: string): boolean =>
  webMenuState.open && webMenuState.sourceKey === sourceKey
