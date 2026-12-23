<template>
  <Teleport to="body">
    <div
      v-if="webMenuState.open"
      class="web-menu-root"
      @mousedown.prevent
      @contextmenu.prevent
    >
      <div
        v-for="panel in panels"
        :key="panel.key"
        :ref="(el) => setPanelRef(panel.depth, el)"
        class="web-menu-panel"
        :class="{ 'is-submenu': panel.depth > 0 }"
        :style="getPanelStyle(panel.depth)"
        role="menu"
        :data-depth="panel.depth"
        @mousedown.prevent
        @contextmenu.prevent
        @mouseenter="handlePanelEnter(panel.depth)"
        @scroll="handlePanelScroll(panel.depth)"
      >
        <template
          v-for="(item, idx) in panel.items"
          :key="getItemKey(panel.key, item, idx)"
        >
          <div
            v-if="item.type === 'separator'"
            class="web-menu-separator"
            role="separator"
          />
          <div
            v-else-if="isMenuHeaderItem(item)"
            class="web-menu-header"
            role="presentation"
            @mouseenter="handleNonSubmenuEnter(panel.depth)"
          >
            {{ formatLabel(item) }}
          </div>
          <div
            v-else
            :ref="(el) => setItemRef(panel.depth, idx, el)"
            class="web-menu-item"
            :class="{
              'is-active': activePath[panel.depth] === idx,
              'is-disabled': item.enabled === false,
              'is-submenu-open': submenuIndices[panel.depth] === idx
            }"
            :role="getItemRole(item)"
            :aria-checked="getAriaChecked(item)"
            :aria-disabled="item.enabled === false ? 'true' : undefined"
            :aria-haspopup="hasMenuSubmenu(item) ? 'menu' : undefined"
            :aria-expanded="
              hasMenuSubmenu(item) ? submenuIndices[panel.depth] === idx : undefined
            "
            :title="formatLabel(item)"
            @mousedown.prevent
            @mouseenter="handleItemEnter(panel.depth, idx, item)"
            @click.stop="handleItemClick(panel.depth, idx, item)"
          >
            <span
              v-if="panel.hasCheckColumn"
              class="web-menu-check"
              aria-hidden="true"
            >
              <ElIcon
                v-if="item.type === 'checkbox' && item.checked"
                class="web-menu-check-icon"
                :size="13"
              >
                <Check />
              </ElIcon>
              <span
                v-else-if="item.type === 'radio' && item.checked"
                class="web-menu-radio-dot"
              />
            </span>
            <span class="web-menu-label">{{ formatLabel(item) }}</span>
            <span
              v-if="formatShortcut(item)"
              class="web-menu-shortcut"
            >{{ formatShortcut(item) }}</span>
            <ElIcon
              v-if="hasMenuSubmenu(item)"
              class="web-menu-arrow"
              :size="12"
              aria-hidden="true"
            >
              <ArrowRight />
            </ElIcon>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
  type ComponentPublicInstance,
  type CSSProperties
} from 'vue'
import { ElIcon } from 'element-plus'
import { ArrowRight, Check } from '@element-plus/icons-vue'
import type { MenuTemplate, MenuTemplateItem } from '@shared/types/menu'
import { isOsx } from '@/platform'
import { formatAccelerator, formatMenuLabel } from './formatAccelerator'
import {
  closeWebMenu,
  hasMenuSubmenu,
  isMenuHeaderItem,
  selectWebMenuItem,
  webMenuState
} from './menuStore'

interface MenuPanelModel {
  key: string
  depth: number
  items: MenuTemplate
  parentIndex: number | null
  hasCheckColumn: boolean
}

interface PanelPosition {
  left: number
  top: number
  visible: boolean
}

const VIEWPORT_MARGIN = 8
const SUBMENU_OVERLAP = 2
const PANEL_VERTICAL_PADDING = 4
const SUBMENU_MIN_WIDTH = 172
const SUBMENU_HOVER_DELAY = 120

const submenuIndices = ref<number[]>([])
const activePath = ref<number[]>([])
const focusedDepth = ref(0)
const panelPositions = reactive<Record<number, PanelPosition>>({})

const panelEls = new Map<number, HTMLElement>()
const itemEls = new Map<string, HTMLElement>()

let hoverTimer: ReturnType<typeof setTimeout> | null = null
let listenersAttached = false

const clearHoverTimer = (): void => {
  if (hoverTimer !== null) {
    clearTimeout(hoverTimer)
    hoverTimer = null
  }
}

const hasCheckableItems = (items: MenuTemplate): boolean =>
  items.some((item) => item.type === 'checkbox' || item.type === 'radio')

const isItemInteractive = (item: MenuTemplateItem | undefined): item is MenuTemplateItem =>
  Boolean(item && item.type !== 'separator' && !isMenuHeaderItem(item) && item.enabled !== false)

const panels = computed<MenuPanelModel[]>(() => {
  if (!webMenuState.open) return []
  const result: MenuPanelModel[] = [
    {
      key: `s${webMenuState.sessionId}-root`,
      depth: 0,
      items: webMenuState.items,
      parentIndex: null,
      hasCheckColumn: hasCheckableItems(webMenuState.items)
    }
  ]

  let currentItems = webMenuState.items
  let pathKey = `s${webMenuState.sessionId}`
  for (let depth = 0; depth < submenuIndices.value.length; depth++) {
    const idx = submenuIndices.value[depth]
    if (idx === undefined) break
    const parentItem = currentItems[idx]
    if (!parentItem || !hasMenuSubmenu(parentItem)) break
    const submenu = parentItem.submenu!
    pathKey = `${pathKey}-${idx}`
    result.push({
      key: pathKey,
      depth: depth + 1,
      items: submenu,
      parentIndex: idx,
      hasCheckColumn: hasCheckableItems(submenu)
    })
    currentItems = submenu
  }

  return result
})

const getItemKey = (panelKey: string, item: MenuTemplateItem, idx: number): string =>
  `${panelKey}:${item.id ?? item.label ?? item.type ?? 'item'}:${idx}`

const formatLabel = (item: MenuTemplateItem): string => formatMenuLabel(item.label ?? '')

const formatShortcut = (item: MenuTemplateItem): string =>
  formatAccelerator(item.accelerator, isOsx)

const getItemRole = (item: MenuTemplateItem): string => {
  if (item.type === 'checkbox') return 'menuitemcheckbox'
  if (item.type === 'radio') return 'menuitemradio'
  return 'menuitem'
}

const getAriaChecked = (item: MenuTemplateItem): 'true' | 'false' | undefined => {
  if (item.type !== 'checkbox' && item.type !== 'radio') return undefined
  return item.checked ? 'true' : 'false'
}

const resolveDomElement = (el: Element | ComponentPublicInstance | null): HTMLElement | null => {
  if (el instanceof HTMLElement) return el
  return null
}

const setPanelRef = (depth: number, el: Element | ComponentPublicInstance | null): void => {
  const domEl = resolveDomElement(el)
  if (domEl) {
    panelEls.set(depth, domEl)
  } else {
    panelEls.delete(depth)
  }
}

const setItemRef = (
  depth: number,
  idx: number,
  el: Element | ComponentPublicInstance | null
): void => {
  const key = `${depth}:${idx}`
  const domEl = resolveDomElement(el)
  if (domEl) {
    itemEls.set(key, domEl)
  } else {
    itemEls.delete(key)
  }
}

const getPanelStyle = (depth: number): CSSProperties => {
  const isRoot = depth === 0
  const minWidth = isRoot ? webMenuState.minWidth : SUBMENU_MIN_WIDTH
  const pos = panelPositions[depth]
  const maxHeight = isRoot && webMenuState.placement === 'top'
    ? `${Math.max(0, webMenuState.position.y - VIEWPORT_MARGIN)}px`
    : undefined
  return {
    left: `${pos?.left ?? (isRoot ? webMenuState.position.x : 0)}px`,
    top: `${pos?.top ?? (isRoot ? webMenuState.position.y : 0)}px`,
    minWidth: `${minWidth}px`,
    maxHeight,
    visibility: pos?.visible ? 'visible' : 'hidden'
  }
}

const clampAxis = (start: number, size: number, viewportSize: number): number => {
  if (start + size > viewportSize - VIEWPORT_MARGIN) {
    return Math.max(VIEWPORT_MARGIN, viewportSize - size - VIEWPORT_MARGIN)
  }
  return Math.max(VIEWPORT_MARGIN, start)
}

const positionPanel = (depth: number): void => {
  const panel = panels.value[depth]
  const panelEl = panelEls.get(depth)
  if (!panel || !panelEl) return

  const viewportWidth = window.innerWidth || 1024
  const viewportHeight = window.innerHeight || 768
  const rect = panelEl.getBoundingClientRect()
  const width = panelEl.offsetWidth || rect.width || (depth === 0 ? webMenuState.minWidth : SUBMENU_MIN_WIDTH)
  const height = panelEl.offsetHeight || rect.height || 0

  if (depth === 0) {
    const top = webMenuState.placement === 'top' ? webMenuState.position.y - height : webMenuState.position.y
    panelPositions[0] = {
      left: clampAxis(webMenuState.position.x, width, viewportWidth),
      top: clampAxis(top, height, viewportHeight),
      visible: true
    }
    return
  }

  const parentPanelEl = panelEls.get(depth - 1)
  const parentItemEl =
    panel.parentIndex !== null ? itemEls.get(`${depth - 1}:${panel.parentIndex}`) : null
  if (!parentPanelEl || !parentItemEl) return

  const parentPanelRect = parentPanelEl.getBoundingClientRect()
  const parentItemRect = parentItemEl.getBoundingClientRect()

  const preferredLeft = parentPanelRect.right - SUBMENU_OVERLAP
  let left = preferredLeft
  if (preferredLeft + width > viewportWidth - VIEWPORT_MARGIN) {
    const flippedLeft = parentPanelRect.left - width + SUBMENU_OVERLAP
    left =
      flippedLeft >= VIEWPORT_MARGIN
        ? flippedLeft
        : Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN)
  }
  if (left < VIEWPORT_MARGIN) {
    left = VIEWPORT_MARGIN
  }

  const top = clampAxis(parentItemRect.top - PANEL_VERTICAL_PADDING, height, viewportHeight)
  panelPositions[depth] = { left, top, visible: true }
}

const updatePositionsFrom = (startDepth = 0): void => {
  for (let depth = startDepth; depth < panels.value.length; depth++) {
    positionPanel(depth)
  }
}

const clearPositionsFrom = (startDepth: number): void => {
  for (const key of Object.keys(panelPositions)) {
    const depth = Number(key)
    if (depth >= startDepth) {
      delete panelPositions[depth]
    }
  }
}

const findInteractiveIndex = (
  items: MenuTemplate,
  startIndex: number,
  direction: 1 | -1
): number => {
  const len = items.length
  if (len === 0) return -1
  let idx = startIndex
  for (let step = 0; step < len; step++) {
    idx = (idx + direction + len) % len
    if (isItemInteractive(items[idx])) return idx
  }
  return -1
}

const scrollItemIntoView = (depth: number, idx: number): void => {
  const el = itemEls.get(`${depth}:${idx}`)
  el?.scrollIntoView?.({ block: 'nearest' })
}

const openSubmenuAt = (depth: number, idx: number, focusFirst: boolean): void => {
  const panel = panels.value[depth]
  const item = panel?.items[idx]
  if (!item || !isItemInteractive(item) || !hasMenuSubmenu(item)) return

  clearHoverTimer()
  clearPositionsFrom(depth + 1)
  submenuIndices.value = [...submenuIndices.value.slice(0, depth), idx]

  if (focusFirst) {
    const firstIdx = findInteractiveIndex(item.submenu!, -1, 1)
    focusedDepth.value = depth + 1
    activePath.value = [...activePath.value.slice(0, depth + 1), firstIdx]
    if (firstIdx >= 0) {
      void nextTick(() => scrollItemIntoView(depth + 1, firstIdx))
    }
  } else {
    activePath.value = [...activePath.value.slice(0, depth), idx]
  }
}

const closeSubmenusFrom = (depth: number): void => {
  if (submenuIndices.value.length <= depth) return
  clearPositionsFrom(depth + 1)
  submenuIndices.value = submenuIndices.value.slice(0, depth)
  activePath.value = activePath.value.slice(0, depth + 1)
  if (focusedDepth.value > depth) {
    focusedDepth.value = depth
  }
}

const scheduleCloseSubmenus = (depth: number): void => {
  clearHoverTimer()
  if (submenuIndices.value.length <= depth) return
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    closeSubmenusFrom(depth)
  }, SUBMENU_HOVER_DELAY)
}

const handlePanelEnter = (_depth: number): void => {
  clearHoverTimer()
}

const handlePanelScroll = (depth: number): void => {
  updatePositionsFrom(depth + 1)
}

const handleNonSubmenuEnter = (depth: number): void => {
  activePath.value = activePath.value.slice(0, depth)
  scheduleCloseSubmenus(depth)
}

const handleItemEnter = (depth: number, idx: number, item: MenuTemplateItem): void => {
  clearHoverTimer()
  if (item.enabled === false) {
    activePath.value = activePath.value.slice(0, depth)
    scheduleCloseSubmenus(depth)
    return
  }

  activePath.value = [...activePath.value.slice(0, depth), idx]
  focusedDepth.value = depth

  if (hasMenuSubmenu(item)) {
    if (submenuIndices.value[depth] === idx) return
    const hasOpenSibling = submenuIndices.value.length > depth
    if (hasOpenSibling) {
      // Short grace delay avoids swapping submenus during diagonal pointer travel.
      hoverTimer = setTimeout(() => {
        hoverTimer = null
        openSubmenuAt(depth, idx, false)
      }, SUBMENU_HOVER_DELAY)
    } else {
      openSubmenuAt(depth, idx, false)
    }
    return
  }

  scheduleCloseSubmenus(depth)
}

const handleItemClick = (depth: number, idx: number, item: MenuTemplateItem): void => {
  if (!isItemInteractive(item)) return
  if (hasMenuSubmenu(item)) {
    openSubmenuAt(depth, idx, false)
    return
  }
  selectWebMenuItem(item)
}

const isInsideAnyPanel = (target: EventTarget | null): boolean => {
  if (!(target instanceof Node)) return false
  for (const el of panelEls.values()) {
    if (el.contains(target)) return true
  }
  return false
}

const handleOutsideMouseDown = (event: MouseEvent): void => {
  if (isInsideAnyPanel(event.target)) return
  const anchor = webMenuState.anchorEl
  if (anchor && event.target instanceof Node && anchor.contains(event.target)) return
  closeWebMenu()
}

const handleOutsideContextMenu = (event: MouseEvent): void => {
  if (isInsideAnyPanel(event.target)) {
    event.preventDefault()
    return
  }
  closeWebMenu()
}

const handleWindowBlur = (): void => {
  closeWebMenu()
}

const handleWindowResize = (): void => {
  closeWebMenu()
}

const handleWindowScroll = (event: Event): void => {
  if (isInsideAnyPanel(event.target)) return
  closeWebMenu()
}

const moveActiveItem = (direction: 1 | -1): void => {
  const depth = Math.min(focusedDepth.value, panels.value.length - 1)
  const panel = panels.value[depth]
  if (!panel) return
  const currentIdx = activePath.value[depth] ?? -1
  const nextIdx = findInteractiveIndex(panel.items, currentIdx, direction)
  if (nextIdx < 0) return
  activePath.value = [...activePath.value.slice(0, depth), nextIdx]
  focusedDepth.value = depth
  scrollItemIntoView(depth, nextIdx)
}

const handleKeyDown = (event: KeyboardEvent): void => {
  if (!webMenuState.open || event.isComposing) return

  if (event.key === 'Tab') {
    closeWebMenu()
    return
  }

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (submenuIndices.value.length > 0) {
      closeSubmenusFrom(submenuIndices.value.length - 1)
    } else {
      closeWebMenu()
    }
    return
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    event.stopPropagation()
    moveActiveItem(1)
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopPropagation()
    moveActiveItem(-1)
    return
  }

  if (event.key === 'ArrowRight') {
    const depth = Math.min(focusedDepth.value, panels.value.length - 1)
    const idx = activePath.value[depth]
    const item = idx !== undefined ? panels.value[depth]?.items[idx] : undefined
    if (idx !== undefined && item && isItemInteractive(item) && hasMenuSubmenu(item)) {
      event.preventDefault()
      event.stopPropagation()
      openSubmenuAt(depth, idx, true)
    }
    return
  }

  if (event.key === 'ArrowLeft') {
    if (focusedDepth.value > 0) {
      event.preventDefault()
      event.stopPropagation()
      closeSubmenusFrom(focusedDepth.value - 1)
    }
    return
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
    const depth = Math.min(focusedDepth.value, panels.value.length - 1)
    const idx = activePath.value[depth]
    const item = idx !== undefined ? panels.value[depth]?.items[idx] : undefined
    if (idx === undefined || !item || !isItemInteractive(item)) return
    if (hasMenuSubmenu(item)) {
      openSubmenuAt(depth, idx, true)
      return
    }
    selectWebMenuItem(item)
  }
}

const attachListeners = (): void => {
  if (listenersAttached) return
  listenersAttached = true
  window.addEventListener('keydown', handleKeyDown, { capture: true })
  window.addEventListener('mousedown', handleOutsideMouseDown, { capture: true })
  window.addEventListener('contextmenu', handleOutsideContextMenu, { capture: true })
  window.addEventListener('blur', handleWindowBlur)
  window.addEventListener('resize', handleWindowResize)
  window.addEventListener('scroll', handleWindowScroll, { capture: true })
}

const detachListeners = (): void => {
  if (!listenersAttached) return
  listenersAttached = false
  window.removeEventListener('keydown', handleKeyDown, { capture: true })
  window.removeEventListener('mousedown', handleOutsideMouseDown, { capture: true })
  window.removeEventListener('contextmenu', handleOutsideContextMenu, { capture: true })
  window.removeEventListener('blur', handleWindowBlur)
  window.removeEventListener('resize', handleWindowResize)
  window.removeEventListener('scroll', handleWindowScroll, { capture: true })
}

const resetViewState = (): void => {
  clearHoverTimer()
  submenuIndices.value = []
  activePath.value = []
  focusedDepth.value = 0
  clearPositionsFrom(0)
  panelEls.clear()
  itemEls.clear()
}

watch(
  () => [webMenuState.open, webMenuState.sessionId] as const,
  ([open]) => {
    resetViewState()
    if (open) {
      attachListeners()
      void nextTick(() => updatePositionsFrom(0))
    } else {
      detachListeners()
    }
  },
  { immediate: true }
)

watch(
  () => panels.value.map((panel) => panel.key).join('|'),
  () => {
    if (!webMenuState.open) return
    void nextTick(() => updatePositionsFrom(0))
  }
)

onBeforeUnmount(() => {
  clearHoverTimer()
  detachListeners()
  panelEls.clear()
  itemEls.clear()
})
</script>

<style>
.web-menu-root {
  position: fixed;
  inset: 0;
  z-index: 3000;
  pointer-events: none;
}

.web-menu-panel {
  position: fixed;
  box-sizing: border-box;
  max-width: min(360px, calc(100vw - 16px));
  max-height: calc(100vh - 16px);
  padding: 4px;
  overflow-x: hidden;
  overflow-y: auto;
  pointer-events: auto;
  user-select: none;
  color: var(--editorColor);
  background: var(--floatBgColor);
  border: 1px solid var(--floatBorderColor);
  border-radius: 10px;
  /* Theme CSS files override --floatShadow with a bare color rather than a shadow list. */
  box-shadow:
    0 12px 32px rgba(15, 15, 15, 0.1),
    0 2px 6px rgba(15, 15, 15, 0.05);
  transform-origin: top left;
  animation: web-menu-enter 120ms cubic-bezier(0.2, 0, 0, 1);
  scrollbar-width: thin;
  scrollbar-color: var(--editorColor30) transparent;
}

body.dark .web-menu-panel {
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.42),
    0 2px 8px rgba(0, 0, 0, 0.24);
}

.web-menu-panel::-webkit-scrollbar {
  width: 6px;
}

.web-menu-panel::-webkit-scrollbar-track {
  background: transparent;
}

.web-menu-panel::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--editorColor30);
}

.web-menu-item {
  display: flex;
  align-items: center;
  min-height: 26px;
  padding: 3px 9px;
  box-sizing: border-box;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.3;
  color: var(--editorColor);
  cursor: pointer;
  transition:
    background-color 80ms ease,
    color 80ms ease;
}

.web-menu-item.is-active,
.web-menu-item.is-submenu-open {
  background: var(--floatHoverColor);
  color: var(--sideBarTitleColor);
}

.web-menu-item.is-disabled {
  color: var(--editorColor40);
  cursor: default;
}

.web-menu-item.is-disabled.is-active,
.web-menu-item.is-disabled.is-submenu-open {
  background: transparent;
  color: var(--editorColor40);
}

.web-menu-check {
  flex: none;
  width: 16px;
  margin-right: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.web-menu-check-icon {
  color: var(--themeColor);
}

.web-menu-radio-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--themeColor);
}

.web-menu-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.web-menu-shortcut {
  flex: none;
  margin-left: 24px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--editorColor50);
  white-space: nowrap;
}

.web-menu-item.is-disabled .web-menu-shortcut,
.web-menu-item.is-disabled .web-menu-arrow {
  color: var(--editorColor30);
}

.web-menu-arrow {
  flex: none;
  margin-left: 14px;
  color: var(--editorColor50);
}

.web-menu-separator {
  height: 1px;
  margin: 3px 8px;
  background: var(--editorColor10);
}

.web-menu-header {
  padding: 4px 9px 2px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.3;
  color: var(--editorColor50);
  cursor: default;
  white-space: nowrap;
}

@keyframes web-menu-enter {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .web-menu-panel {
    animation: none;
  }
  .web-menu-item {
    transition: none;
  }
}
</style>
