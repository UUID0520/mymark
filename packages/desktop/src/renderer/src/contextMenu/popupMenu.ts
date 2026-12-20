// Open renderer-defined context menus through the unified floating Web menu.

import type { MenuTemplate, MenuTemplateItem, MenuPopupPosition } from '@shared/types/menu'
import { openWebMenu } from '@/components/webMenu/menuStore'

// Renderer-side click handler. Receives the optional payload supplied when the
// popup was opened (e.g. a tab id).
export type MenuClickHandler = (payload: unknown) => void

export interface ContextMenuItem {
  id?: string
  label?: string
  // Loose `string` here lets the menu factories emit plain `'separator'`
  // literals without `as const`. The serializer only special-cases 'separator'.
  type?: string
  accelerator?: string
  enabled?: boolean
  checked?: boolean
  submenu?: ContextMenuItem[]
  click?: (...args: unknown[]) => void
}

let nextId = 1
const nextItemId = (): string => `mi-${nextId++}`

const serialize = (
  items: Array<ContextMenuItem | null | undefined>,
  handlers: Map<string, MenuClickHandler | undefined>
): MenuTemplate => {
  const out: MenuTemplateItem[] = []
  for (const item of items) {
    if (!item) continue
    if (item.type === 'separator') {
      out.push({ type: 'separator' })
      continue
    }
    const id = item.id ? `${item.id}-${nextItemId()}` : nextItemId()
    handlers.set(id, item.click as MenuClickHandler | undefined)
    out.push({
      id,
      label: item.label,
      type: item.type as MenuTemplateItem['type'],
      accelerator: item.accelerator,
      enabled: item.enabled !== false,
      checked: !!item.checked,
      submenu: item.submenu ? serialize(item.submenu, handlers) : undefined
    })
  }
  return out
}

export const popupContextMenu = (
  items: Array<ContextMenuItem | null | undefined>,
  position: MenuPopupPosition,
  payload: unknown = {}
): void => {
  const handlers = new Map<string, MenuClickHandler | undefined>()
  const template = serialize(items, handlers)

  openWebMenu(template, position, {
    sourceKey: 'context-menu',
    minWidth: 180,
    onSelect: (item) => {
      if (!item.id) return
      const handler = handlers.get(item.id)
      if (typeof handler === 'function') {
        try {
          handler(payload)
        } catch (err) {
          console.error(err)
        }
      }
    },
    onClose: () => {
      handlers.clear()
    }
  })
}
