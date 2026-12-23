<template>
  <div>
    <div
      class="title-bar-editor-bg"
      :class="{ 'tabs-visible': showTabBar }"
    />
    <div
      class="title-bar"
      :class="[
        { active: active },
        { 'tabs-visible': showTabBar },
        { frameless: titleBarStyle === 'custom' },
        { isOsx: isOsx }
      ]"
      :data-tauri-drag-region="isDraggableTitleBar ? '' : undefined"
    >
      <div
        v-if="titleBarStyle !== 'native' || isOsx"
        class="title"
        :data-tauri-drag-region="isDraggableTitleBar ? '' : undefined"
        @dblclick="handleTitleDoubleClick"
      >
        <span
          v-if="!filename"
          :data-tauri-drag-region="isDraggableTitleBar ? '' : undefined"
        >MyMark</span>
        <span
          v-else
          :data-tauri-drag-region="isDraggableTitleBar ? '' : undefined"
        >
          <span
            class="save-dot"
            :class="{ show: !isSaved }"
          />
          <span
            class="path"
            dir="ltr"
            :title="pathname || filename"
            :data-tauri-drag-region="isDraggableTitleBar ? '' : undefined"
          >
            <span
              v-if="paths.length"
              class="path-directories"
            >
              <span
                v-for="(path, index) of paths"
                :key="index"
                class="path-segment"
              >
                <bdi class="path-segment-name">{{ path }}</bdi>
                <el-icon
                  class="path-arrow"
                  :size="12"
                >
                  <ArrowRight />
                </el-icon>
              </span>
            </span>
            <bdi
              class="filename"
              :class="{ isOsx: platform === 'darwin' }"
              :data-tauri-no-drag="platform === 'darwin' ? '' : undefined"
              @click="rename"
            >
              {{ filename }}
            </bdi>
          </span>
        </span>
      </div>
      <div
        :class="showCustomTitleBar ? 'left-toolbar title-no-drag' : 'right-toolbar'"
        data-tauri-no-drag
      >
        <button
          v-if="showCustomTitleBar"
          ref="menuButtonRef"
          type="button"
          class="plain-button frameless-titlebar-menu title-no-drag"
          :class="{ 'is-open': appMenuOpen }"
          data-tauri-no-drag
          aria-haspopup="menu"
          :aria-expanded="appMenuOpen"
          :aria-label="t('titleBar.applicationMenu')"
          @click.stop="handleMenuClick"
        >
          <span class="text-center-vertical">&#9776;</span>
        </button>
      </div>
      <div
        v-if="titleBarStyle === 'custom' && !isFullScreen && !isOsx"
        class="right-toolbar window-controls"
        :class="[{ 'title-no-drag': titleBarStyle === 'custom' }]"
        data-tauri-no-drag
      >
        <icon-tooltip :content="t('titleBar.minimize')">
          <button
            type="button"
            class="plain-button frameless-titlebar-button frameless-titlebar-minimize"
            data-tauri-no-drag
            :aria-label="t('titleBar.minimize')"
            @click.stop="handleMinimizeClick"
          >
            <span>
              <svg
                width="10"
                height="10"
              >
                <path :d="windowIconMinimize" />
              </svg>
            </span>
          </button>
        </icon-tooltip>
        <icon-tooltip :content="maximizeLabel">
          <button
            type="button"
            class="plain-button frameless-titlebar-button frameless-titlebar-toggle"
            data-tauri-no-drag
            :aria-label="maximizeLabel"
            @click.stop="handleMaximizeClick"
          >
            <span>
              <svg
                width="10"
                height="10"
              >
                <path
                  v-show="!isMaximized"
                  :d="windowIconMaximize"
                />
                <path
                  v-show="isMaximized"
                  :d="windowIconRestore"
                />
              </svg>
            </span>
          </button>
        </icon-tooltip>
        <icon-tooltip
          :content="t('titleBar.close')"
          placement="bottom-end"
        >
          <button
            type="button"
            class="plain-button frameless-titlebar-button frameless-titlebar-close"
            data-tauri-no-drag
            :aria-label="t('titleBar.close')"
            @click.stop="handleCloseClick"
          >
            <span>
              <svg
                width="10"
                height="10"
              >
                <path :d="windowIconClose" />
              </svg>
            </span>
          </button>
        </icon-tooltip>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { usePreferencesStore } from '@/store/preferences.js'
import { useLayoutStore } from '@/store/layout.js'
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { minimizePath, restorePath, maximizePath, closePath } from '../../assets/window-controls.js'
import { PATH_SEPARATOR } from '../../config'
import {
  bootInfo,
  executeCommand,
  getApplicationMenuTemplate,
  isOsx as isOsxPlatform,
  onEvent,
  windowControl
} from '@/platform'
import {
  closeWebMenu,
  isWebMenuOpenFor,
  openWebMenu
} from '@/components/webMenu/menuStore'
import { pathBreadcrumb } from './pathBreadcrumb'
import { buildWindowTitle } from './windowTitle'
import { useEditorStore } from '@/store/editor'
import { useI18n } from 'vue-i18n'
import { ArrowRight } from '@element-plus/icons-vue'
import IconTooltip from '@/components/iconTooltip/index.vue'

interface ProjectInfo {
  name?: string
}

const props = defineProps<{
  project?: ProjectInfo | null
  filename?: string
  pathname?: string
  active?: boolean
  platform?: string
  isSaved?: boolean
}>()

const preferencesStore = usePreferencesStore()
const layoutStore = useLayoutStore()
const editorStore = useEditorStore()
const { t } = useI18n()

const isOsx = isOsxPlatform
const windowIconMinimize = minimizePath
const windowIconRestore = restorePath
const windowIconMaximize = maximizePath
const windowIconClose = closePath

const bootWindowState = bootInfo as { isFullScreen?: boolean; isMaximized?: boolean }
const rawBootWindowState =
  typeof window !== 'undefined'
    ? (window as Window & {
        __MARKTEXT_TAURI_BOOT__?: { isFullScreen?: boolean; isMaximized?: boolean }
      }).__MARKTEXT_TAURI_BOOT__
    : undefined
const initialFullScreen = bootWindowState.isFullScreen ?? rawBootWindowState?.isFullScreen
const initialMaximized = bootWindowState.isMaximized ?? rawBootWindowState?.isMaximized
const isFullScreen = ref(Boolean(initialFullScreen))
const isMaximized = ref(Boolean(initialMaximized))

onMounted(async () => {
  if (typeof initialFullScreen === 'boolean' && typeof initialMaximized === 'boolean') {
    return
  }
  try {
    const [fs, max] = await Promise.all([
      windowControl.isFullScreen(),
      windowControl.isMaximized()
    ])
    isFullScreen.value = !!fs
    isMaximized.value = !!max
  } catch {
    // Window state is best-effort; keep the previous values if the query fails.
  }
})

const { titleBarStyle } = storeToRefs(preferencesStore)
const { showTabBar } = storeToRefs(layoutStore)

const paths = computed(() => pathBreadcrumb(props.pathname ?? '', PATH_SEPARATOR))

const isDraggableTitleBar = computed(() => titleBarStyle.value === 'custom' || isOsx)

const showCustomTitleBar = computed(() => {
  return titleBarStyle.value === 'custom' && !isOsx
})

const maximizeLabel = computed(() =>
  isMaximized.value ? t('titleBar.restore') : t('titleBar.maximize')
)

watch(
  () => [props.filename, props.project?.name] as const,
  ([filename, projectName]) => {
    document.title = buildWindowTitle(filename, projectName ?? '', isOsx)
  },
  { immediate: true }
)

const handleCloseClick = () => {
  windowControl.close()
}

const handleMaximizeClick = async () => {
  if (isFullScreen.value) {
    windowControl.setFullScreen(false)
    return
  }
  if (isMaximized.value) windowControl.unmaximize()
  else windowControl.maximize()
}

const handleTitleDoubleClick = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('.filename.isOsx')) return
  if (isOsx) {
    event.stopPropagation()
    handleMaximizeClick()
  }
}

const handleMinimizeClick = () => {
  windowControl.minimize()
}

const APP_MENU_SOURCE = 'app-menu'
const menuButtonRef = ref<HTMLButtonElement | null>(null)
const appMenuOpen = computed(() => isWebMenuOpenFor(APP_MENU_SOURCE))
let appMenuRequestId = 0

const handleMenuClick = async () => {
  if (isWebMenuOpenFor(APP_MENU_SOURCE)) {
    appMenuRequestId += 1
    closeWebMenu()
    return
  }
  const button = menuButtonRef.value
  if (!button) return
  const rect = button.getBoundingClientRect()
  const requestId = ++appMenuRequestId
  try {
    const template = await getApplicationMenuTemplate()
    if (requestId !== appMenuRequestId || !menuButtonRef.value || template.length === 0) {
      return
    }
    openWebMenu(
      template,
      { x: Math.max(8, rect.left), y: rect.bottom + 6 },
      {
        sourceKey: APP_MENU_SOURCE,
        anchorEl: menuButtonRef.value,
        minWidth: 180,
        onSelect: (item) => {
          if (item.id) void executeCommand(item.id)
        }
      }
    )
  } catch (err) {
    console.error('Failed to load application menu template:', err)
  }
}

const rename = () => {
  if (props.platform === 'darwin') {
    editorStore.RESPONSE_FOR_RENAME()
  }
}

const onMaximize = () => {
  isMaximized.value = true
}
const onUnmaximize = () => {
  isMaximized.value = false
}
const onEnterFullScreen = () => {
  isFullScreen.value = true
}
const onLeaveFullScreen = () => {
  isFullScreen.value = false
}

const offMaximize = onEvent('mt::window-maximize', onMaximize)
const offUnmaximize = onEvent('mt::window-unmaximize', onUnmaximize)
const offEnterFullScreen = onEvent('mt::window-enter-full-screen', onEnterFullScreen)
const offLeaveFullScreen = onEvent('mt::window-leave-full-screen', onLeaveFullScreen)

onBeforeUnmount(() => {
  appMenuRequestId += 1
  if (isWebMenuOpenFor(APP_MENU_SOURCE)) {
    closeWebMenu()
  }
  offMaximize()
  offUnmaximize()
  offEnterFullScreen()
  offLeaveFullScreen()
})
</script>

<style scoped>
.title-bar-editor-bg {
  height: var(--titleBarHeight);
  background: var(--editorBgColor);
  position: relative;
  left: 0;
  top: 0;
  right: 0;
}
.title-bar {
  user-select: none;
  background: transparent;
  height: var(--titleBarHeight);
  box-sizing: border-box;
  color: var(--editorColor50);
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  z-index: 2;
  transition: color 0.4s ease-in-out;
  cursor: default;
}
.active {
  color: var(--editorColor);
}
img {
  height: 90%;
  margin-top: 1px;
  vertical-align: top;
}
.title {
  padding: 0 190px;
  height: 100%;
  line-height: var(--titleBarHeight);
  font-size: 14px;
  text-align: center;
  transition: all 0.25s ease-in-out;
  & .filename {
    transition: all 0.25s ease-in-out;
  }
  &::after {
    content: '';
    position: absolute;
    top: 0;
    height: 1px;
    width: 100%;
    z-index: 1;
  }
}
div.title > span {
  display: flex;
  align-items: baseline;
  justify-content: center;
}

div.title > span > .path {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  min-width: 0;
}

.path-directories,
.path-segment {
  display: flex;
  align-items: center;
  min-width: 0;
  overflow: hidden;
}

.path-segment {
  gap: 3px;
  padding-inline-end: 3px;
}

.path-segment-name,
.filename {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.path-arrow {
  flex: none;
}

.filename {
  flex: none;
  max-width: 100%;
}

.title-bar .title .filename.isOsx:hover {
  color: var(--themeColor);
}

.active .save-dot {
  flex: none;
  margin-right: 0.25rem;
  width: 8px;
  height: 8px;
  display: inline-block;
  border-radius: 50%;
  background: var(--highlightThemeColor);
  opacity: 0.7;
  visibility: hidden;
}
.active .save-dot.show {
  visibility: visible;
}
.title:hover {
  color: var(--sideBarTitleColor);
}

.left-toolbar {
  padding: 0 10px;
  height: 100%;
  position: absolute;
  top: 0;
  left: 0;
  width: 190px;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.right-toolbar {
  height: 100%;
  position: absolute;
  top: 0;
  right: 0;
  width: 190px;
  display: flex;
  align-items: center;
  flex-direction: row-reverse;
  & .item {
    margin-right: 10px;
  }
}

.frameless-titlebar-button {
  position: relative;
  display: block;
  width: 46px;
  height: var(--titleBarHeight);
}
/* `.right-toolbar` lays its items out in reverse. The window controls are
   listed minimize → close and laid out forwards, so Tab moves left to right. */
.window-controls {
  width: 138px;
  flex-direction: row;
}
.frameless-titlebar-button > span {
  position: absolute;
  display: inline-flex;
  top: 50%;
  left: 50%;
  transform: translateX(-50%) translateY(-50%);
}
.frameless-titlebar-menu {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: 6px;
  color: var(--sideBarColor);
  transition:
    background-color 0.2s ease-in-out,
    color 0.2s ease-in-out;
}
.frameless-titlebar-menu:hover,
.frameless-titlebar-menu.is-open {
  background: var(--sideBarBgColor);
  color: var(--sideBarTitleColor);
}
.frameless-titlebar-close:hover {
  background-color: rgb(228, 79, 79);
}
.frameless-titlebar-minimize:hover,
.frameless-titlebar-toggle:hover {
  background-color: rgba(0, 0, 0, 0.1);
}
.frameless-titlebar-button svg {
  fill: #000000;
}
.frameless-titlebar-close:hover svg {
  fill: #ffffff;
}

.text-center-vertical {
  display: inline-block;
  vertical-align: middle;
  line-height: normal;
}
</style>
