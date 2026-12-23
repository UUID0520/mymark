<template>
  <footer class="editor-footer">
    <div class="editor-footer-bar">
      <div class="editor-footer-left">
        <icon-tooltip
          :content="t('footerBar.toggleSideBar')"
          placement="top-start"
        >
          <span class="editor-footer-anchor">
            <button
              type="button"
              class="plain-button editor-footer-icon-btn editor-footer-sidebar-toggle"
              :aria-label="t('footerBar.toggleSideBar')"
              :aria-pressed="showSideBar"
              @click="toggleSideBar"
            >
              <svg
                class="editor-footer-icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path
                  v-if="showSideBar"
                  d="M10 3.5 5.5 8 10 12.5"
                />
                <template v-else>
                  <circle
                    cx="8"
                    cy="8"
                    r="5"
                  />
                  <circle
                    cx="8"
                    cy="8"
                    r="2.2"
                    fill="currentColor"
                    stroke="none"
                  />
                </template>
              </svg>
            </button>
          </span>
        </icon-tooltip>
        <icon-tooltip
          :content="sourceModeLabel"
          placement="top-start"
        >
          <span class="editor-footer-anchor">
            <button
              type="button"
              class="plain-button editor-footer-icon-btn editor-footer-source-toggle"
              :class="{ 'editor-footer-source-exit': sourceCode }"
              :aria-label="sourceModeLabel"
              :aria-pressed="sourceCode"
              :disabled="!currentFile || isReadOnly"
              @click="toggleSourceCode"
            >
              <svg
                class="editor-footer-icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3 7 13" />
              </svg>
              <span
                v-if="sourceCode"
                class="editor-footer-source-label"
              >{{
                sourceModeLabel
              }}</span>
            </button>
          </span>
        </icon-tooltip>
        <div
          class="editor-footer-menus"
          role="group"
          :aria-label="t('titleBar.applicationMenu')"
        >
          <icon-tooltip
            :content="t('menu.settings')"
            placement="top-start"
          >
            <span class="editor-footer-anchor">
              <button
                type="button"
                class="plain-button editor-footer-icon-btn"
                :aria-label="t('menu.settings')"
                @click.stop="executeCommand('file.preferences')"
              >
                <Setting
                  class="editor-footer-icon"
                  aria-hidden="true"
                />
              </button>
            </span>
          </icon-tooltip>
          <icon-tooltip
            v-for="menu in menus"
            :key="menu.id"
            :content="menu.label"
            placement="top-start"
          >
            <span class="editor-footer-anchor">
              <button
                type="button"
                class="plain-button editor-footer-icon-btn"
                :aria-label="menu.label"
                aria-haspopup="menu"
                :aria-expanded="isWebMenuOpenFor(menu.sourceKey)"
                @mousedown.prevent
                @click.stop="toggleMenu(menu.id, menu.sourceKey, $event)"
              >
                <svg
                  class="editor-footer-icon"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path :d="menu.icon" />
                </svg>
              </button>
            </span>
          </icon-tooltip>
        </div>
      </div>
      <div
        v-if="currentFile && !sourceCode"
        class="editor-footer-right"
      >
        <icon-tooltip
          :content="t('footerBar.spellCheck')"
          placement="top-end"
        >
          <span class="editor-footer-anchor">
            <button
              type="button"
              class="plain-button editor-footer-icon-btn editor-footer-spellcheck-toggle"
              :class="{ 'is-active': spellcheckerEnabled }"
              :aria-label="t('footerBar.spellCheck')"
              :aria-pressed="spellcheckerEnabled"
              @click="toggleSpellcheck"
            >
              <svg
                class="editor-footer-icon editor-footer-icon--spellcheck"
                viewBox="0 0 18 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M2.5 12.5 6 3.5l3.5 9M3.8 9.5h4.4M10 10.5l2 2 4-4.5" />
              </svg>
            </button>
          </span>
        </icon-tooltip>
        <document-statistics
          v-if="currentFile.wordCount"
          :pathname="currentFile.pathname"
          :markdown="currentFile.markdown"
          :word-count="currentFile.wordCount"
          :selection-word-count="selectionWordCount"
          :is-saved="currentFile.isSaved"
          :read-only="isReadOnly"
          :mode-changing="!!currentFile.modeChanging"
          @toggle-reading="setReadingMode"
        />
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { Setting } from '@element-plus/icons-vue'
import { isDarkThemeId } from 'common/theme'
import type { MenuTemplateItem } from '@shared/types/menu'
import bus from '@/bus'
import IconTooltip from '@/components/iconTooltip/index.vue'
import DocumentStatistics from '@/components/titleBar/documentStatistics.vue'
import { formatMenuLabel } from '@/components/webMenu/formatAccelerator'
import {
  closeWebMenu,
  isWebMenuOpenFor,
  openWebMenu,
  webMenuState
} from '@/components/webMenu/menuStore'
import { executeCommand, getApplicationMenuTemplate } from '@/platform'
import { useEditorStore } from '@/store/editor'
import { useLayoutStore } from '@/store/layout'
import { usePreferencesStore } from '@/store/preferences'

const props = defineProps<{ sourceCode: boolean }>()

const MENU_SOURCE_PREFIX = 'editor-footer-menu:'
const TOGGLE_THEME_MODE_ITEM = 'footer.toggle-theme-mode'

const menuGroups = [
  {
    id: 'file',
    labelKey: 'menu.file.file',
    icon: 'M9 2.5H4.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6L9 2.5ZM9 2.5V6h3.5M6 8.5h4M6 11h4'
  },
  {
    id: 'edit',
    labelKey: 'menu.edit.edit',
    icon: 'M3.5 10.5 10.8 3.2a1.4 1.4 0 0 1 2 2l-7.3 7.3-3 .5.5-3ZM9.7 4.3l2 2'
  },
  {
    id: 'paragraphMenu',
    labelKey: 'menu.paragraph.paragraph',
    icon: 'M12.8 3H6.4a3 3 0 0 0 0 6H8m0-6v10m3-10v10'
  },
  {
    id: 'formatMenu',
    labelKey: 'menu.format.format',
    icon: 'M4.4 10 7.2 3h1.6l2.8 7M5.5 7.5h5M3 13h10'
  },
  {
    id: 'window',
    labelKey: 'menu.window.title',
    icon: 'M3.5 3.5h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM2.5 6.2h11'
  },
  {
    id: 'theme',
    labelKey: 'menu.theme.theme',
    icon: 'M8 2.4c-3.2 0-5.7 2.5-5.7 5.6 0 3 2.3 5.5 5.2 5.6 1.1 0 1.6-.8 1.2-1.6-.3-.6-.1-1.3.6-1.5h1.4c1.7 0 3-1.3 3-3C13.7 4.6 11.1 2.4 8 2.4ZM5.1 7.5h.1M7 5.4h.1M9.7 5.5h.1'
  },
  {
    id: 'view',
    labelKey: 'menu.view.view',
    icon: 'M1.9 8S4.1 4.3 8 4.3 14.1 8 14.1 8 11.9 11.7 8 11.7 1.9 8 1.9 8ZM9.7 8a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 1 1 3.4 0Z'
  },
  {
    id: 'help',
    labelKey: 'menu.help.help',
    icon: 'M13.7 8a5.7 5.7 0 1 1-11.4 0 5.7 5.7 0 1 1 11.4 0ZM6.5 6.3a1.55 1.55 0 1 1 2.2 1.4c-.6.3-.7.5-.7 1.1M8 11h.03'
  }
]

const { t } = useI18n()
const preferencesStore = usePreferencesStore()
const editorStore = useEditorStore()
const { showSideBar } = storeToRefs(useLayoutStore())
const { currentFile, selectionWordCount } = storeToRefs(editorStore)
const { spellcheckerEnabled, theme } = storeToRefs(preferencesStore)
const isReadOnly = computed(() => Boolean(currentFile.value?.readOnly))
const sourceModeLabel = computed(() =>
  props.sourceCode ? t('footerBar.exitSourceCodeMode') : t('commands.view.toggleSourceCodeMode')
)
const themeModeLabel = computed(() =>
  isDarkThemeId(theme.value) ? t('footerBar.switchToLightMode') : t('footerBar.switchToDarkMode')
)
const menus = computed(() =>
  menuGroups.map((menu) => ({
    id: menu.id,
    icon: menu.icon,
    label: formatMenuLabel(t(menu.labelKey)),
    sourceKey: `${MENU_SOURCE_PREFIX}${menu.id}`
  }))
)

const toggleSideBar = (): void => {
  bus.emit('view:toggle-layout-entry', 'showSideBar')
}

const toggleSourceCode = (): void => {
  if (!currentFile.value || isReadOnly.value) return
  bus.emit('view:toggle-view-entry', 'sourceCode')
}

const toggleSpellcheck = (): void => {
  preferencesStore.SET_SINGLE_PREFERENCE({
    type: 'spellcheckerEnabled',
    value: !spellcheckerEnabled.value
  })
}

const setReadingMode = (readOnly: boolean): void => {
  if (currentFile.value) void editorStore.SET_READ_ONLY(currentFile.value.id, readOnly)
}

const selectMenuItem = (item: MenuTemplateItem): void => {
  if (item.id === TOGGLE_THEME_MODE_ITEM) {
    preferencesStore.TOGGLE_THEME_MODE()
    return
  }
  if (item.id) void executeCommand(item.id)
}

let menuRequestId = 0

const toggleMenu = async (menuId: string, sourceKey: string, event: MouseEvent): Promise<void> => {
  const anchorEl = event.currentTarget
  if (!(anchorEl instanceof HTMLButtonElement)) return
  const requestId = ++menuRequestId
  if (isWebMenuOpenFor(sourceKey)) {
    closeWebMenu()
    return
  }

  const { sessionId } = webMenuState
  try {
    const template = await getApplicationMenuTemplate()
    if (
      requestId !== menuRequestId ||
      sessionId !== webMenuState.sessionId ||
      !anchorEl.isConnected
    )
      return

    const group = template.find((item) => item.id === menuId && item.visible !== false)
    if (!group?.submenu?.length) return
    let items =
      group.enabled === false
        ? group.submenu.map((item) => ({ ...item, enabled: false }))
        : group.submenu

    if (menuId === 'theme') {
      items = [
        { id: TOGGLE_THEME_MODE_ITEM, label: themeModeLabel.value },
        { type: 'separator' },
        ...items
      ]
    }

    const { left, top } = anchorEl.getBoundingClientRect()
    openWebMenu(
      items,
      { x: left, y: top - 6 },
      { sourceKey, anchorEl, placement: 'top', onSelect: selectMenuItem }
    )
  } catch (err) {
    console.error('Failed to load application menu template:', err)
  }
}

onBeforeUnmount(() => {
  if (webMenuState.sourceKey?.startsWith(MENU_SOURCE_PREFIX)) {
    closeWebMenu()
  }
})
</script>

<style scoped>
.editor-footer {
  flex: none;
  container-type: inline-size;
  background: var(--editorBgColor);
}
.editor-footer-bar {
  --footer-button-width: 28px;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  column-gap: 8px;
  min-height: 30px;
  padding: 0 6px;
}
.editor-footer-left,
.editor-footer-right,
.editor-footer-menus {
  display: flex;
  align-items: center;
  gap: 2px;
}
.editor-footer-left,
.editor-footer-right {
  min-height: 30px;
}
.editor-footer-right {
  margin-inline-start: auto;
}
.editor-footer-menus {
  margin-inline-start: 4px;
}
.editor-footer-menus::before {
  content: '';
  flex: none;
  width: 1px;
  height: 14px;
  margin-inline-end: 3px;
  background: var(--editorColor10);
}
.editor-footer-anchor {
  display: inline-flex;
}
.editor-footer-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--footer-button-width);
  height: 26px;
  border-radius: 4px;
  color: var(--editorColor50);
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}
.editor-footer-icon-btn:hover:not(:disabled),
.editor-footer-icon-btn[aria-expanded='true'] {
  background: var(--sideBarItemHoverBgColor);
  color: var(--sideBarTitleColor);
}
.editor-footer-icon-btn.is-active {
  color: var(--themeColor);
}
.editor-footer-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.editor-footer-icon-btn:focus-visible {
  outline: 1px solid var(--themeColor);
  outline-offset: 1px;
}
.editor-footer-icon {
  width: 14px;
  height: 14px;
  flex: none;
}
.editor-footer-icon--spellcheck {
  width: 16px;
}
.editor-footer-source-exit {
  width: auto;
  padding: 0 8px;
  gap: 6px;
  background: var(--sideBarBgColor);
  color: var(--editorColor);
  font-size: 12px;
  white-space: nowrap;
}
@container (max-width: 480px) {
  .editor-footer-source-exit {
    width: var(--footer-button-width);
    padding: 0;
  }
  .editor-footer-source-label {
    display: none;
  }
}
@container (max-width: 360px) {
  .editor-footer-bar {
    --footer-button-width: 24px;
  }
}
</style>
