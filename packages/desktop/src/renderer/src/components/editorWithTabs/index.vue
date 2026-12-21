<template>
  <div
    class="editor-with-tabs"
    :style="{ 'max-width': `calc(100vw - ${effectiveSideBarWidth}px)`, '--editor-min-width': `${MIN_EDITOR_WIDTH}px` }"
  >
    <tabs v-show="showTabBar" />
    <div class="container">
      <div class="document-body">
        <div class="document-body-content">
          <editor
            :markdown="markdown"
            :cursor="cursor"
            :text-direction="textDirection"
            :platform="platform"
          />
          <source-code
            v-if="sourceCode"
            :markdown="markdown"
            :muya-index-cursor="muyaIndexCursor"
            :text-direction="textDirection"
          />
        </div>
        <div
          class="editor-footer-bar"
          :class="{ 'is-source-mode': sourceCode }"
        >
          <template v-if="sourceCode">
            <button
              type="button"
              class="plain-button editor-footer-source-toggle editor-footer-source-exit"
              :aria-label="t('footerBar.exitSourceCodeMode')"
              aria-pressed="true"
              :disabled="isReadOnly"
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
                <path d="M5.5 4.5 2 8l3.5 3.5" />
                <path d="M10.5 4.5 14 8l-3.5 3.5" />
                <path d="M9 3 7 13" />
              </svg>
              <span>{{ t('footerBar.exitSourceCodeMode') }}</span>
            </button>
          </template>
          <template v-else>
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
                      v-if="showSideBar"
                      class="editor-footer-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M10 3.5 5.5 8 10 12.5" />
                    </svg>
                    <svg
                      v-else
                      class="editor-footer-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      aria-hidden="true"
                    >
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
                    </svg>
                  </button>
                </span>
              </icon-tooltip>
              <icon-tooltip
                :content="t('commands.view.toggleSourceCodeMode')"
                placement="top-start"
              >
                <span class="editor-footer-anchor">
                  <button
                    type="button"
                    class="plain-button editor-footer-icon-btn editor-footer-source-toggle"
                    :aria-label="t('commands.view.toggleSourceCodeMode')"
                    aria-pressed="false"
                    :disabled="isReadOnly"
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
                      <path d="M5.5 4.5 2 8l3.5 3.5" />
                      <path d="M10.5 4.5 14 8l-3.5 3.5" />
                      <path d="M9 3 7 13" />
                    </svg>
                  </button>
                </span>
              </icon-tooltip>
              <icon-tooltip
                :content="themeModeLabel"
                placement="top-start"
              >
                <span class="editor-footer-anchor">
                  <button
                    type="button"
                    class="plain-button editor-footer-icon-btn editor-footer-theme-toggle"
                    :aria-label="themeModeLabel"
                    :data-theme-mode="isDarkTheme ? 'dark' : 'light'"
                    @click="toggleThemeMode"
                  >
                    <svg
                      v-if="isDarkTheme"
                      class="editor-footer-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <circle
                        cx="8"
                        cy="8"
                        r="3"
                      />
                      <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
                    </svg>
                    <svg
                      v-else
                      class="editor-footer-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M13 9.5A5.2 5.2 0 0 1 6.5 3a5.2 5.2 0 1 0 6.5 6.5Z" />
                    </svg>
                  </button>
                </span>
              </icon-tooltip>
            </div>
            <div class="editor-footer-right">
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
                      <path d="M2.5 12.5 6 3.5l3.5 9" />
                      <path d="M3.8 9.5h4.4" />
                      <path d="m10 10.5 2 2 4-4.5" />
                    </svg>
                  </button>
                </span>
              </icon-tooltip>
              <document-statistics
                v-if="wordCount"
                :pathname="pathname"
                :markdown="markdown"
                :word-count="wordCount"
                :selection-word-count="selectionWordCount"
                :is-saved="isSaved"
                :read-only="isReadOnly"
                :mode-changing="!!currentFile?.modeChanging"
                @toggle-reading="setReadingMode"
              />
            </div>
          </template>
        </div>
      </div>
    </div>
    <tab-notifications />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { isDarkThemeId } from 'common/theme'
import { useEditorStore } from '@/store/editor'
import { useLayoutStore } from '@/store/layout'
import { usePreferencesStore } from '@/store/preferences'
import { MIN_EDITOR_WIDTH } from '@/util/editorLayout'
import { storeToRefs } from 'pinia'
import type { FileWordCount } from '@shared/types/files'
import bus from '@/bus'
import IconTooltip from '@/components/iconTooltip/index.vue'
import DocumentStatistics from '@/components/titleBar/documentStatistics.vue'
import Tabs from './tabs.vue'
import Editor from './editor.vue'
import TabNotifications from './notifications.vue'

const SourceCode = defineAsyncComponent(() => import('./sourceCode.vue'))

defineProps<{
  markdown: string
  // Tab cursor payloads cross the store boundary as unknown.
  cursor: unknown
  muyaIndexCursor?: unknown
  sourceCode: boolean
  showTabBar: boolean
  textDirection: string
  platform: string
  pathname?: string
  wordCount?: FileWordCount | null
  selectionWordCount?: FileWordCount | null
  isSaved?: boolean
}>()

const { t } = useI18n()
const preferencesStore = usePreferencesStore()
const editorStore = useEditorStore()
const { effectiveSideBarWidth, showSideBar } = storeToRefs(useLayoutStore())
const { currentFile } = storeToRefs(editorStore)
const { spellcheckerEnabled, theme } = storeToRefs(preferencesStore)
const isReadOnly = computed(() => Boolean(currentFile.value?.readOnly))
const isDarkTheme = computed(() => isDarkThemeId(theme.value))
const themeModeLabel = computed(() =>
  isDarkTheme.value ? t('footerBar.switchToLightMode') : t('footerBar.switchToDarkMode')
)

const toggleSideBar = (): void => {
  bus.emit('view:toggle-layout-entry', 'showSideBar')
}

const toggleSourceCode = (): void => {
  if (isReadOnly.value) return
  bus.emit('view:toggle-view-entry', 'sourceCode')
}

const toggleThemeMode = (): void => {
  preferencesStore.TOGGLE_THEME_MODE()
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
</script>

<style scoped>
.editor-with-tabs {
  position: relative;
  height: 100%;
  flex: 1;
  min-width: 0;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--editorBgColor);
  & > .container {
    display: flex;
    position: relative;
    min-height: 0;
    flex: 1;
    overflow-x: auto;
    overflow-y: hidden;
  }
}
.document-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: var(--editor-min-width);
  container-type: inline-size;
  height: 100%;
  overflow: hidden;
}
.document-body-content {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.editor-footer-bar {
  flex: none;
  height: 30px;
  padding: 0 6px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--editorBgColor);
}
.editor-footer-bar.is-source-mode {
  padding: 0;
}
.editor-footer-left,
.editor-footer-right {
  display: flex;
  align-items: center;
  gap: 2px;
}
.editor-footer-anchor {
  display: inline-flex;
}
.editor-footer-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 26px;
  border-radius: 4px;
  color: var(--editorColor50);
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}
.editor-footer-icon-btn:hover:not(:disabled) {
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
.editor-footer-icon-btn:focus-visible,
.editor-footer-source-exit:focus-visible {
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
  height: 14px;
}
.editor-footer-source-exit {
  height: 30px;
  padding: 0 12px;
  gap: 6px;
  border-radius: 0;
  background: var(--sideBarBgColor);
  color: var(--editorColor);
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  white-space: nowrap;
  transition: background-color 0.16s ease;
}
.editor-footer-source-exit:hover:not(:disabled) {
  background: var(--sideBarItemHoverBgColor);
}
.editor-footer-source-exit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.container:has(.is-resizing) {
  cursor: col-resize;
  user-select: none;
}
</style>
