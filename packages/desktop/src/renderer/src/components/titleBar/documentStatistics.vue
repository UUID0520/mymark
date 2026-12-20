<template>
  <el-popover
    v-model:visible="visible"
    trigger="hover"
    placement="top-end"
    :width="248"
    :offset="8"
    :show-arrow="false"
    popper-class="document-statistics-popover"
    @show="refreshFileInfo"
  >
    <template #reference>
      <el-button
        class="word-count document-statistics-trigger"
        text
        :title="triggerFullLabel"
        :aria-label="t('titleBar.documentStatistics.open')"
        @click.stop="handleMetricClick"
      >
        <span class="document-statistics-trigger__value">{{ triggerCount }}</span>
        <span class="document-statistics-trigger__label">{{ triggerUnitLabel }}</span>
        <svg
          class="document-statistics-trigger__chevrons"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M3.5 4.5 6 2l2.5 2.5" />
          <path d="M3.5 7.5 6 10l2.5-2.5" />
        </svg>
      </el-button>
    </template>

    <div
      class="document-statistics"
      role="dialog"
      :aria-label="t('titleBar.documentStatistics.title')"
    >
      <section class="document-statistics__section">
        <div class="document-statistics__heading document-statistics__heading--bordered">
          {{ t('titleBar.documentStatistics.title') }}
        </div>
        <div class="document-statistics__summary-grid">
          <template
            v-for="row in summaryRows"
            :key="row.key"
          >
            <span class="document-statistics__summary-value">{{ row.value }}</span>
            <span class="document-statistics__summary-label">{{ row.label }}</span>
          </template>
        </div>
      </section>

      <el-divider class="document-statistics__divider" />

      <section class="document-statistics__section">
        <div class="document-statistics__file-row document-statistics__reading-mode">
          <label
            class="document-statistics__file-label"
            for="document-reading-mode"
          >
            <el-icon class="document-statistics__icon"><Lock /></el-icon>
            {{ t('readingMode.title') }}
          </label>
          <el-switch
            id="document-reading-mode"
            class="document-statistics__mode-switch"
            :model-value="readOnly"
            :loading="modeChanging"
            :aria-label="t('readingMode.title')"
            @change="handleReadingChange"
          />
        </div>
      </section>

      <el-divider class="document-statistics__divider" />

      <section class="document-statistics__section document-statistics__width">
        <el-text
          class="document-statistics__heading"
          tag="div"
          type="info"
          size="small"
        >
          {{ t('preferences.editor.textEditor.contentWidth') }}
        </el-text>
        <div
          class="document-statistics__width-group"
          role="radiogroup"
          :aria-label="t('preferences.editor.textEditor.contentWidth')"
        >
          <button
            v-for="preset in EDITOR_WIDTH_PRESETS"
            :key="preset.id"
            type="button"
            role="radio"
            class="document-statistics__width-option"
            :class="{ 'is-active': preset.id === activeWidthPresetId }"
            :aria-checked="preset.id === activeWidthPresetId"
            @click="handleEditorWidthChange(preset.value)"
          >
            {{ t(preset.labelKey) }}
          </button>
        </div>
      </section>

      <el-divider class="document-statistics__divider" />

      <section class="document-statistics__section">
        <el-text
          class="document-statistics__heading"
          tag="div"
          type="info"
          size="small"
        >
          {{ t('titleBar.documentStatistics.fileInformation') }}
        </el-text>
        <div class="document-statistics__file-info">
          <div class="document-statistics__file-row">
            <span class="document-statistics__file-label">
              <el-icon class="document-statistics__icon"><Calendar /></el-icon>
              {{ t('titleBar.documentStatistics.created') }}
            </span>
            <span class="document-statistics__file-value">{{ createdText }}</span>
          </div>
          <div class="document-statistics__file-row">
            <span class="document-statistics__file-label">
              <el-icon class="document-statistics__icon"><Clock /></el-icon>
              {{ t('titleBar.documentStatistics.lastModified') }}
            </span>
            <span class="document-statistics__file-value">{{ modifiedText }}</span>
          </div>
        </div>
      </section>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { Calendar, Clock, Lock } from '@element-plus/icons-vue'
import type { FileWordCount } from '@shared/types/files'
import { fileUtils } from '@/platform'
import { usePreferencesStore } from '@/store/preferences'
import { EDITOR_WIDTH_PRESETS, resolveEditorWidthPreset } from '@/util/editorWidth'
import { formatCountPair, formatTimestamp } from './documentStatisticsFormat'
import { loadStatMetric, saveStatMetric, type StatMetric } from './documentStatisticsPersistence'

const props = defineProps<{
  pathname?: string
  markdown?: string
  wordCount?: FileWordCount | null
  selectionWordCount?: FileWordCount | null
  isSaved?: boolean
  readOnly?: boolean
  modeChanging?: boolean
}>()

const emit = defineEmits<{
  'toggle-reading': [readOnly: boolean]
}>()

const { t, locale } = useI18n()
const preferencesStore = usePreferencesStore()
const { editorLineWidth } = storeToRefs(preferencesStore)

const activeWidthPresetId = computed(() => resolveEditorWidthPreset(editorLineWidth.value))

const handleEditorWidthChange = (value: string): void => {
  preferencesStore.SET_SINGLE_PREFERENCE({ type: 'editorLineWidth', value })
}

const handleReadingChange = (value: boolean | string | number): void => {
  emit('toggle-reading', Boolean(value))
}

interface MetricConfig {
  labelKey: string
  shortLabelKey: string
}

const METRIC_CYCLE: readonly StatMetric[] = ['word', 'character', 'paragraph', 'all']
const METRIC_CONFIG: Record<StatMetric, MetricConfig> = {
  word: {
    labelKey: 'menu.counter.words',
    shortLabelKey: 'titleBar.documentStatistics.wordsShort'
  },
  character: {
    labelKey: 'menu.counter.characters',
    shortLabelKey: 'titleBar.documentStatistics.charsShort'
  },
  paragraph: {
    labelKey: 'menu.counter.paragraphs',
    shortLabelKey: 'titleBar.documentStatistics.paragraphsShort'
  },
  all: {
    labelKey: 'menu.counter.charactersWithSpaces',
    shortLabelKey: 'titleBar.documentStatistics.charsShort'
  }
}

const visible = ref(false)
const activeMetric = ref<StatMetric>(loadStatMetric())
const fileInfo = ref<{ createdAt: number | null; modifiedAt: number | null } | null>(null)
let fileInfoRequest = 0

const lineCount = computed(() => {
  const md = props.markdown ?? ''
  if (md.length === 0) return 1
  return md.split(/\r?\n/).length
})

const readingMinutesText = computed(() => {
  const words = props.wordCount?.word ?? 0
  if (words <= 200) return '≤ 1'
  return String(Math.ceil(words / 200))
})

const summaryRows = computed(() => {
  const metrics = props.wordCount
  return [
    {
      key: 'minutes',
      label: t('titleBar.documentStatistics.minutes'),
      value: readingMinutesText.value
    },
    {
      key: 'lines',
      label: t('titleBar.documentStatistics.lines'),
      value: formatCountPair(lineCount.value, undefined, locale.value)
    },
    {
      key: 'words',
      label: t('titleBar.documentStatistics.wordsShort'),
      value: formatCountPair(metrics?.word ?? 0, props.selectionWordCount?.word, locale.value)
    },
    {
      key: 'chars',
      label: t('titleBar.documentStatistics.charsShort'),
      value: formatCountPair(
        metrics?.character ?? 0,
        props.selectionWordCount?.character,
        locale.value
      )
    }
  ]
})

const triggerFullLabel = computed(() => t(METRIC_CONFIG[activeMetric.value].labelKey))
const triggerUnitLabel = computed(() => t(METRIC_CONFIG[activeMetric.value].shortLabelKey))
const triggerCount = computed(() =>
  formatCountPair(
    props.wordCount?.[activeMetric.value] ?? 0,
    props.selectionWordCount?.[activeMetric.value],
    locale.value
  )
)

const handleMetricClick = (): void => {
  const index = METRIC_CYCLE.indexOf(activeMetric.value)
  activeMetric.value = METRIC_CYCLE[(index + 1) % METRIC_CYCLE.length]!
}

const createdText = computed(
  () =>
    formatTimestamp(fileInfo.value?.createdAt, locale.value) ??
    t('titleBar.documentStatistics.unavailable')
)
const modifiedText = computed(
  () =>
    formatTimestamp(fileInfo.value?.modifiedAt, locale.value) ??
    t('titleBar.documentStatistics.unavailable')
)

const refreshFileInfo = async (): Promise<void> => {
  const pathname = props.pathname
  const request = ++fileInfoRequest
  if (!pathname) {
    fileInfo.value = null
    return
  }

  try {
    const stats = await fileUtils.stat(pathname)
    if (request !== fileInfoRequest) return
    fileInfo.value = {
      createdAt: stats.birthtimeMs > 0 ? stats.birthtimeMs : null,
      modifiedAt: stats.mtimeMs > 0 ? stats.mtimeMs : null
    }
  } catch {
    if (request === fileInfoRequest) fileInfo.value = null
  }
}

watch(activeMetric, saveStatMetric)

watch(
  () => props.pathname,
  () => {
    fileInfoRequest += 1
    fileInfo.value = null
  }
)

watch(
  () => props.isSaved,
  (saved, wasSaved) => {
    if (saved && !wasSaved && visible.value) void refreshFileInfo()
  }
)
</script>

<style scoped>
.document-statistics-trigger {
  height: 24px;
  padding: 0 6px;
  gap: 3px;
  border-radius: 4px;
  color: var(--editorColor50);
  font-size: 12px;
  line-height: 24px;
  font-variant-numeric: tabular-nums;
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}

.document-statistics-trigger.el-button.is-text,
.document-statistics-trigger.el-button.is-text:hover,
.document-statistics-trigger.el-button.is-text:focus,
.document-statistics-trigger.el-button.is-text:focus-visible,
.document-statistics-trigger.el-button.is-text:active {
  border: 0 solid transparent;
  background-color: transparent;
  box-shadow: none;
}

.document-statistics-trigger.el-button.is-text:hover,
.document-statistics-trigger.el-button.is-text:focus-visible,
.document-statistics-trigger.el-button.is-text:active {
  background: var(--sideBarItemHoverBgColor);
  color: var(--sideBarTitleColor);
}

.document-statistics-trigger.el-button.is-text:focus-visible {
  outline: 1px solid var(--themeColor);
  outline-offset: 1px;
}

.document-statistics-trigger__value {
  color: inherit;
}

.document-statistics-trigger__label {
  margin-left: 2px;
  color: inherit;
}

.document-statistics-trigger__chevrons {
  width: 11px;
  height: 11px;
  margin-left: 2px;
  opacity: 0.72;
  flex: none;
}

.document-statistics {
  color: var(--editorColor);
}

.document-statistics__section + .document-statistics__section {
  margin-top: 2px;
}

.document-statistics__heading {
  margin-bottom: 8px;
  color: var(--editorColor50);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.document-statistics__heading--bordered {
  margin: -2px -14px 10px;
  padding: 0 14px 8px;
  border-bottom: 1px solid var(--editorColor10);
  font-size: 13px;
  color: var(--editorColor50);
}

.document-statistics__summary-grid {
  display: grid;
  grid-template-columns: minmax(52px, auto) 1fr;
  align-items: baseline;
  column-gap: 14px;
  row-gap: 6px;
  padding: 2px 4px;
  font-size: 13px;
}

.document-statistics__summary-value {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--editorColor);
}

.document-statistics__summary-label {
  color: var(--editorColor);
}

.document-statistics__divider {
  margin: 10px 0;
  border-color: var(--editorColor10);
}

.document-statistics__icon {
  flex: none;
  margin-right: 10px;
  color: var(--editorColor50);
  font-size: 16px;
}

.document-statistics__file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}

.document-statistics__mode-switch {
  margin-left: auto;
  flex: none;
}

.document-statistics__reading-mode .document-statistics__file-label {
  flex: 1;
  min-width: 0;
  white-space: normal;
}

.document-statistics__reading-mode .document-statistics__icon {
  flex-shrink: 0;
}

.document-statistics__file-row + .document-statistics__file-row {
  margin-top: 10px;
}

.document-statistics__file-info .document-statistics__file-row {
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.document-statistics__file-label {
  flex: none;
  display: inline-flex;
  align-items: center;
  color: var(--editorColor);
  font-size: 14px;
  white-space: nowrap;
}

.document-statistics__file-value {
  flex: none;
  margin-left: auto;
  color: var(--editorColor50);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.document-statistics__file-info .document-statistics__file-value {
  margin-left: 0;
  padding-left: 30px;
}

.document-statistics__width-group {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--editorColor10);
  border-radius: 8px;
  background: var(--editorColor04);
  box-sizing: border-box;
}

.document-statistics__width-option {
  height: 28px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--editorColor50);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    border-color 0.16s ease;
}

.document-statistics__width-option:hover:not(.is-active) {
  color: var(--editorColor);
  background: var(--floatHoverColor);
}

.document-statistics__width-option.is-active {
  background: var(--themeColor10);
  border-color: var(--themeColor30);
  color: var(--themeColor);
}

.document-statistics__width-option:focus-visible {
  outline: 1px solid var(--themeColor);
  outline-offset: 1px;
}
</style>

<style>
.document-statistics-popover.el-popover.el-popper {
  padding: 12px 14px;
  border: 1px solid var(--floatBorderColor);
  border-radius: 8px;
  background: var(--floatBgColor);
  box-shadow:
    0 10px 28px rgba(15, 15, 15, 0.1),
    0 2px 6px rgba(15, 15, 15, 0.05);
  color: var(--editorColor);
}

body.dark .document-statistics-popover.el-popover.el-popper {
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.42),
    0 2px 8px rgba(0, 0, 0, 0.24);
}
</style>
