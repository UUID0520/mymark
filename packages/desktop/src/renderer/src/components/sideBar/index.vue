<template>
  <div
    v-show="showSideBar"
    class="side-bar"
    :style="{ width: `${finalSideBarWidth}px` }"
  >
    <div
      class="sidebar-tabs"
      role="tablist"
      :aria-label="t('sideBar.icons.files')"
      data-tauri-no-drag
    >
      <button
        type="button"
        role="tab"
        class="plain-button sidebar-tab"
        :class="{ 'is-active': rightColumn === 'files' && sidebarTab === 'files' }"
        :aria-selected="rightColumn === 'files' && sidebarTab === 'files'"
        @click="selectTab('files')"
      >
        {{ t('sideBar.icons.files') }}
      </button>
      <button
        type="button"
        role="tab"
        class="plain-button sidebar-tab"
        :class="{ 'is-active': rightColumn === 'files' && sidebarTab === 'outline' }"
        :aria-selected="rightColumn === 'files' && sidebarTab === 'outline'"
        @click="selectTab('outline')"
      >
        {{ t('sideBar.icons.outline') }}
      </button>
    </div>
    <div class="sidebar-content">
      <side-bar-search
        v-if="rightColumn === 'search'"
        @back="returnToFiles"
      />
      <toc
        v-else-if="sidebarTab === 'outline'"
        :visible="showSideBar && sidebarTab === 'outline'"
      />
      <tree
        v-else
        :tabs="tabs"
      />
    </div>
    <div
      ref="dragBar"
      class="drag-bar"
      data-tauri-no-drag
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useLayoutStore } from '@/store/layout'
import { useEditorStore } from '@/store/editor'
import { useI18n } from 'vue-i18n'
import Tree from './tree.vue'
import SideBarSearch from './search.vue'
import Toc from './toc.vue'
import { storeToRefs } from 'pinia'

const { t } = useI18n()
const layoutStore = useLayoutStore()
const editorStore = useEditorStore()

const dragBar = ref<HTMLDivElement | null>(null)

const sideBarViewWidth = ref(280)

const { rightColumn, sidebarTab, showSideBar, sideBarWidth } = storeToRefs(layoutStore)

const { tabs } = storeToRefs(editorStore)

watch(sideBarWidth, (width) => {
  sideBarViewWidth.value = Number(width)
})

const finalSideBarWidth = computed<number>(() => {
  if (!showSideBar.value) return 0
  return Math.min(layoutStore.sideBarMaximumWidth, Math.max(220, sideBarViewWidth.value))
})

let stopDragging: (() => void) | undefined

onUnmounted(() => stopDragging?.())

onMounted(() => {
  nextTick(() => {
    const dragBarEl = dragBar.value
    if (!dragBarEl) return
    let startX = 0
    let currentSideBarWidth = +sideBarWidth.value
    let startWidth = currentSideBarWidth

    sideBarViewWidth.value = currentSideBarWidth

    const mouseUpHandler = (): void => {
      document.removeEventListener('mousemove', mouseMoveHandler, false)
      document.removeEventListener('mouseup', mouseUpHandler, false)
      layoutStore.SET_SIDE_BAR_WIDTH(currentSideBarWidth)
    }

    const mouseMoveHandler = (event: MouseEvent): void => {
      const offset = event.clientX - startX
      currentSideBarWidth = startWidth + offset
      sideBarViewWidth.value = currentSideBarWidth
    }

    const mouseDownHandler = (event: MouseEvent): void => {
      startX = event.clientX
      startWidth = +sideBarWidth.value
      document.addEventListener('mousemove', mouseMoveHandler, false)
      document.addEventListener('mouseup', mouseUpHandler, false)
    }

    dragBarEl.addEventListener('mousedown', mouseDownHandler, false)
    stopDragging = () => {
      dragBarEl.removeEventListener('mousedown', mouseDownHandler, false)
      document.removeEventListener('mousemove', mouseMoveHandler, false)
      document.removeEventListener('mouseup', mouseUpHandler, false)
    }
  })
})

const selectTab = (tab: 'files' | 'outline'): void => {
  layoutStore.SET_SIDEBAR_TAB(tab)
}

const returnToFiles = (): void => {
  layoutStore.SET_SIDEBAR_TAB('files')
}
</script>

<style scoped>
.side-bar {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 280px;
  height: 100vh;
  min-width: 220px;
  padding-top: 32px;
  box-sizing: border-box;
  position: relative;
  color: var(--sideBarColor);
  user-select: none;
  background: var(--sideBarBgColor);
  border-right: 1px solid var(--editorColor10);
}

.sidebar-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  flex-shrink: 0;
  height: 40px;
  padding: 0 12px;
}

.sidebar-tab {
  position: relative;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--editorColor50);
  font-size: 13px;
  font-weight: 400;
  line-height: 1;
  transition: color 0.15s ease;
}

.sidebar-tab:hover {
  color: var(--sideBarTitleColor);
}

.sidebar-tab.is-active {
  color: var(--sideBarTitleColor);
  font-weight: 600;
}

.sidebar-tab.is-active::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 2px;
  width: 68%;
  min-width: 52px;
  height: 2px;
  border-radius: 1px;
  background: var(--sideBarTitleColor);
  transform: translateX(-50%);
}

.sidebar-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.drag-bar {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  width: 3px;
  cursor: col-resize;
}

.drag-bar:hover {
  border-right: 2px solid var(--iconColor);
}
</style>
