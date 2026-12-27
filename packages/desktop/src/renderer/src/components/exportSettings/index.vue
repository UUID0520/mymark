<template>
  <div class="print-settings-dialog">
    <el-dialog
      v-model="showExportSettingsDialog"
      :show-close="false"
      :modal="true"
      custom-class="ag-dialog-table"
      width="500px"
    >
      <h3>{{ t('exportSettings.title') }}</h3>
      <el-tabs v-model="activeName">
        <el-tab-pane
          :label="t('exportSettings.page.label')"
          name="page"
        >
          <div v-if="!isPrintable && !isImage">
            <text-box
              :description="t('exportSettings.page.pageTitle')"
              :input="htmlTitle"
              :emit-time="0"
              :on-change="(value: unknown) => onSelectChange('htmlTitle', value)"
            />
          </div>

          <div v-if="isHtml">
            <cur-select
              :description="t('exportSettings.html.format')"
              :value="htmlFormat"
              :options="htmlFormatList"
              :on-change="(value: unknown) => onSelectChange('htmlFormat', value)"
            />
            <bool
              v-if="!isUnstyledHtml"
              :description="t('exportSettings.html.outline')"
              :bool="htmlSidebarOutline"
              :on-change="(value: unknown) => onSelectChange('htmlSidebarOutline', value)"
            />
            <bool
              v-else
              :description="t('exportSettings.showFrontMatter')"
              :bool="showFrontMatter"
              :on-change="(value: unknown) => onSelectChange('showFrontMatter', value)"
            />
            <div class="html-export-text">
              <label for="html-export-header">{{ t('exportSettings.html.header') }}</label>
              <el-input
                id="html-export-header"
                v-model="htmlHeader"
                type="textarea"
                :rows="2"
              />
              <label for="html-export-footer">{{ t('exportSettings.html.footer') }}</label>
              <el-input
                id="html-export-footer"
                v-model="htmlFooter"
                type="textarea"
                :rows="2"
              />
            </div>
          </div>

          <div v-if="isImage">
            <cur-select
              class="image-format-select"
              :description="t('exportSettings.image.format')"
              :value="imageFormat"
              :options="imageFormatList"
              :on-change="(value: unknown) => onSelectChange('imageFormat', value)"
            />
            <cur-select
              class="image-width-select"
              :description="t('exportSettings.image.width')"
              :value="imageWidth"
              :options="imageWidthList"
              :on-change="(value: unknown) => onSelectChange('imageWidth', value)"
            />
            <cur-select
              class="image-scale-select"
              :description="t('exportSettings.image.scale')"
              :value="imageScale"
              :options="imageScaleList"
              :on-change="(value: unknown) => onSelectChange('imageScale', value)"
            />
            <range
              :description="t('exportSettings.image.padding')"
              :value="imagePadding"
              :min="0"
              :max="120"
              unit="px"
              :step="4"
              :on-change="(value: unknown) => onSelectChange('imagePadding', value)"
            />
            <range
              v-if="imageFormat === 'jpeg'"
              class="image-quality"
              :description="t('exportSettings.image.quality')"
              :value="imageQuality"
              :min="1"
              :max="100"
              unit="%"
              :step="1"
              :on-change="(value: unknown) => onSelectChange('imageQuality', value)"
            />
          </div>

          <div v-if="isPrintable">
            <div v-if="exportType === 'pdf'">
              <cur-select
                class="page-size-select"
                :description="t('exportSettings.page.pageSize')"
                :value="pageSize"
                :options="pageSizeList"
                :on-change="(value: unknown) => onSelectChange('pageSize', value)"
              />
              <div
                v-if="pageSize === 'custom'"
                class="row"
              >
                <div>{{ t('exportSettings.page.widthHeight') }}</div>
                <el-input-number
                  v-model="pageSizeWidth"
                  size="mini"
                  controls-position="right"
                  :min="100"
                />
                <el-input-number
                  v-model="pageSizeHeight"
                  size="mini"
                  controls-position="right"
                  :min="100"
                />
              </div>

              <bool
                :description="t('exportSettings.page.landscapeOrientation')"
                :bool="isLandscape"
                :on-change="(value: unknown) => onSelectChange('isLandscape', value)"
              />
            </div>

            <div class="row">
              <div class="description">
                {{ t('exportSettings.page.pageMargin') }}
              </div>
              <div>
                <div class="label">
                  {{ t('exportSettings.page.topBottom') }}
                </div>
                <el-input-number
                  v-model="pageMarginTop"
                  size="mini"
                  controls-position="right"
                  :min="0"
                  :max="100"
                />
                <el-input-number
                  v-model="pageMarginBottom"
                  size="mini"
                  controls-position="right"
                  :min="0"
                  :max="100"
                />
              </div>
              <div>
                <div class="label">
                  {{ t('exportSettings.page.leftRight') }}
                </div>
                <el-input-number
                  v-model="pageMarginLeft"
                  size="mini"
                  controls-position="right"
                  :min="0"
                  :max="100"
                />
                <el-input-number
                  v-model="pageMarginRight"
                  size="mini"
                  controls-position="right"
                  :min="0"
                  :max="100"
                />
              </div>
            </div>
          </div>
        </el-tab-pane>
        <el-tab-pane
          v-if="!isUnstyledHtml"
          :label="t('exportSettings.style.label')"
          name="style"
        >
          <bool
            :description="t('exportSettings.style.overwriteThemeFont')"
            :bool="fontSettingsOverwrite"
            :on-change="(value: unknown) => onSelectChange('fontSettingsOverwrite', value)"
          />
          <div v-if="fontSettingsOverwrite">
            <font-text-box
              :description="t('exportSettings.style.fontFamily')"
              :value="fontFamily"
              :on-change="(value: unknown) => onSelectChange('fontFamily', value)"
            />
            <range
              :description="t('exportSettings.style.fontSize')"
              :value="fontSize"
              :min="8"
              :max="32"
              unit="px"
              :step="1"
              :on-change="(value: unknown) => onSelectChange('fontSize', value)"
            />
            <range
              :description="t('exportSettings.style.lineHeight')"
              :value="lineHeight"
              :min="1.0"
              :max="2.0"
              :step="0.1"
              :on-change="(value: unknown) => onSelectChange('lineHeight', value)"
            />
          </div>
          <bool
            :description="t('exportSettings.autoNumberingHeadings')"
            :bool="autoNumberingHeadings"
            :on-change="(value: unknown) => onSelectChange('autoNumberingHeadings', value)"
          />
          <bool
            :description="t('exportSettings.showFrontMatter')"
            :bool="showFrontMatter"
            :on-change="(value: unknown) => onSelectChange('showFrontMatter', value)"
          />
        </el-tab-pane>
        <el-tab-pane
          v-if="!isUnstyledHtml"
          :label="t('exportSettings.theme.label')"
          name="theme"
        >
          <div class="text">
            {{ t('exportSettings.theme.description') }}
          </div>
          <cur-select
            :description="t('exportSettings.theme.theme')"
            :value="theme"
            :options="themeList"
            :on-change="(value: unknown) => onSelectChange('theme', value)"
          />
        </el-tab-pane>
        <el-tab-pane
          v-if="isPrintable"
          :label="t('exportSettings.headerFooter.label')"
          name="header"
        >
          <div class="text">
            {{ t('exportSettings.headerFooter.description') }}
          </div>
          <cur-select
            :description="t('exportSettings.headerFooter.headerType')"
            :value="headerType"
            :options="headerFooterTypes"
            :on-change="(value: unknown) => onSelectChange('headerType', value)"
          />
          <text-box
            v-if="headerType === 2"
            :description="t('exportSettings.headerFooter.leftHeaderText')"
            :input="headerTextLeft"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('headerTextLeft', value)"
          />
          <text-box
            v-if="headerType !== 0"
            :description="t('exportSettings.headerFooter.mainHeaderText')"
            :input="headerTextCenter"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('headerTextCenter', value)"
          />
          <text-box
            v-if="headerType === 2"
            :description="t('exportSettings.headerFooter.rightHeaderText')"
            :input="headerTextRight"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('headerTextRight', value)"
          />

          <cur-select
            :description="t('exportSettings.headerFooter.footerType')"
            :value="footerType"
            :options="headerFooterTypes"
            :on-change="(value: unknown) => onSelectChange('footerType', value)"
          />
          <text-box
            v-if="footerType === 2"
            :description="t('exportSettings.headerFooter.leftFooterText')"
            :input="footerTextLeft"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('footerTextLeft', value)"
          />
          <text-box
            v-if="footerType !== 0"
            :description="t('exportSettings.headerFooter.mainFooterText')"
            :input="footerTextCenter"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('footerTextCenter', value)"
          />
          <text-box
            v-if="footerType === 2"
            :description="t('exportSettings.headerFooter.rightFooterText')"
            :input="footerTextRight"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('footerTextRight', value)"
          />

          <bool
            :description="t('exportSettings.headerFooter.customizeStyle')"
            :bool="headerFooterCustomize"
            :on-change="(value: unknown) => onSelectChange('headerFooterCustomize', value)"
          />

          <div v-if="headerFooterCustomize">
            <bool
              :description="t('exportSettings.headerFooter.allowStyled')"
              :bool="headerFooterStyled"
              :on-change="(value: unknown) => onSelectChange('headerFooterStyled', value)"
            />
            <range
              :description="t('exportSettings.headerFooter.fontSize')"
              :value="headerFooterFontSize"
              :min="8"
              :max="20"
              unit="px"
              :step="1"
              :on-change="(value: unknown) => onSelectChange('headerFooterFontSize', value)"
            />
          </div>
        </el-tab-pane>

        <el-tab-pane
          :label="t('exportSettings.toc.label')"
          name="toc"
        >
          <p class="text">
            {{ t('exportSettings.toc.description') }}
          </p>
          <bool
            :description="t('exportSettings.toc.includeTopHeading')"
            :detailed-description="t('exportSettings.toc.includeTopHeadingDetail')"
            :bool="tocIncludeTopHeading"
            :on-change="(value: unknown) => onSelectChange('tocIncludeTopHeading', value)"
          />
          <text-box
            :description="t('exportSettings.toc.title')"
            :input="tocTitle"
            :emit-time="0"
            :on-change="(value: unknown) => onSelectChange('tocTitle', value)"
          />
        </el-tab-pane>
      </el-tabs>
      <div class="button-controlls">
        <button
          class="button-primary"
          @click="handleClicked"
        >
          {{ t('exportSettings.export') }}
        </button>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch, type Ref } from 'vue'
import bus from '../../bus'
import { loadExportSettings, saveExportSettings } from './persistence'
import Bool from '@/prefComponents/common/bool/index.vue'
import CurSelect from '@/prefComponents/common/select/index.vue'
import FontTextBox from '@/prefComponents/common/fontTextBox/index.vue'
import Range from '@/prefComponents/common/range/index.vue'
import TextBox from '@/prefComponents/common/textBox/index.vue'
import { getPageSizeList, getHeaderFooterTypes, getExportThemeList } from './exportOptions'
import { fileUtils, paths, platformPath } from '@/platform'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const exportType = ref('')
const isImage = computed(() => exportType.value === 'png' || exportType.value === 'jpeg')
const isHtml = computed(() => exportType.value === 'styledHtml')
const isUnstyledHtml = computed(() => isHtml.value && htmlFormat.value === 'html')
const themesLoaded = ref(false)
const isPrintable = computed(() => exportType.value === 'pdf' || exportType.value === 'print')
const showExportSettingsDialog = ref(false)
const activeName = ref('page')
const htmlTitle = ref('')
const htmlFormat = ref<'styledHtml' | 'html'>('styledHtml')
const htmlSidebarOutline = ref(false)
const htmlHeader = ref('')
const htmlFooter = ref('')
const htmlFormatList = computed(() => [
  { label: t('exportSettings.html.styled'), value: 'styledHtml' },
  { label: t('exportSettings.html.unstyled'), value: 'html' }
])
const imageFormat = ref<'png' | 'jpeg'>('png')
const imageWidth = ref(1000)
const imageScale = ref(2)
const imagePadding = ref(40)
const imageQuality = ref(92)
const imageFormatList = ref([
  { label: t('exportSettings.image.png'), value: 'png' },
  { label: t('exportSettings.image.jpeg'), value: 'jpeg' }
])
const imageWidthList = [
  { label: '800 px', value: 800 },
  { label: '1000 px', value: 1000 },
  { label: '1200 px', value: 1200 },
  { label: '1440 px', value: 1440 }
]
const imageScaleList = [
  { label: '1x', value: 1 },
  { label: '2x', value: 2 },
  { label: '3x', value: 3 }
]
const pageSize = ref('A4')
const pageSizeWidth = ref(210)
const pageSizeHeight = ref(297)
const isLandscape = ref(false)
const pageMarginTop = ref(20)
const pageMarginRight = ref(15)
const pageMarginBottom = ref(20)
const pageMarginLeft = ref(15)
const fontSettingsOverwrite = ref(false)
const fontFamily = ref('Default')
const fontSize = ref(14)
const lineHeight = ref(1.5)
const autoNumberingHeadings = ref(false)
const showFrontMatter = ref(false)
const theme = ref('default')
const themeList = ref(getExportThemeList())
const pageSizeList = ref(getPageSizeList())
const headerFooterTypes = ref(getHeaderFooterTypes())
const headerType = ref(0)
const headerTextLeft = ref('')
const headerTextCenter = ref('')
const headerTextRight = ref('')
const footerType = ref(0)
const footerTextLeft = ref('')
const footerTextCenter = ref('')
const footerTextRight = ref('')
const headerFooterCustomize = ref(false)
const headerFooterStyled = ref(true)
const headerFooterFontSize = ref(12)
const tocTitle = ref('')
const tocIncludeTopHeading = ref(true)

// #2287 — persist the chosen export options across sessions. Every option ref
// is registered here; changes are saved to localStorage and restored on mount.
const persistableSettings: Record<string, Ref<unknown>> = {
  htmlTitle,
  htmlFormat,
  htmlSidebarOutline,
  htmlHeader,
  htmlFooter,
  imageFormat,
  imageWidth,
  imageScale,
  imagePadding,
  imageQuality,
  pageSize,
  pageSizeWidth,
  pageSizeHeight,
  isLandscape,
  pageMarginTop,
  pageMarginRight,
  pageMarginBottom,
  pageMarginLeft,
  fontSettingsOverwrite,
  fontFamily,
  fontSize,
  lineHeight,
  autoNumberingHeadings,
  showFrontMatter,
  theme,
  headerType,
  headerTextLeft,
  headerTextCenter,
  headerTextRight,
  footerType,
  footerTextLeft,
  footerTextCenter,
  footerTextRight,
  headerFooterCustomize,
  headerFooterStyled,
  headerFooterFontSize,
  tocTitle,
  tocIncludeTopHeading
}

const restoreExportSettings = () => {
  const saved = loadExportSettings()
  for (const key of Object.keys(persistableSettings)) {
    if (key in saved) onSelectChange(key, saved[key])
  }
}

watch(Object.values(persistableSettings), () => {
  saveExportSettings(
    Object.fromEntries(
      Object.entries(persistableSettings).map(([key, settingRef]) => [key, settingRef.value])
    )
  )
})

onMounted(() => {
  restoreExportSettings()
  bus.on('showExportDialog', showDialog)
  bus.on('language-changed', updateTranslations)
})

onBeforeUnmount(() => {
  bus.off('showExportDialog', showDialog)
  bus.off('language-changed', updateTranslations)
})

const updateTranslations = () => {
  themeList.value = getExportThemeList()
  pageSizeList.value = getPageSizeList()
  headerFooterTypes.value = getHeaderFooterTypes()
  imageFormatList.value = [
    { label: t('exportSettings.image.png'), value: 'png' },
    { label: t('exportSettings.image.jpeg'), value: 'jpeg' }
  ]
}

const showDialog = (type: unknown) => {
  const exportTypeValue = String(type ?? '')
  exportType.value = exportTypeValue
  if (exportTypeValue === 'png' || exportTypeValue === 'jpeg') {
    imageFormat.value = exportTypeValue
  }
  const hiddenPage = (!isPrintable.value && activeName.value === 'header') ||
    (isUnstyledHtml.value && ['style', 'theme'].includes(activeName.value))
  if (hiddenPage) {
    activeName.value = 'page'
  }

  showExportSettingsDialog.value = true
  bus.emit('editor-blur')

  if (!themesLoaded.value) {
    themesLoaded.value = true
    loadThemesFromDisk()
  }
}

const handleClicked = () => {
  const type = isHtml.value ? htmlFormat.value : isImage.value ? imageFormat.value : exportType.value
  const options: Record<string, unknown> = {
    type,
    pageSize: pageSize.value,
    pageSizeWidth: pageSizeWidth.value,
    pageSizeHeight: pageSizeHeight.value,
    isLandscape: isLandscape.value,
    pageMarginTop: pageMarginTop.value,
    pageMarginRight: pageMarginRight.value,
    pageMarginBottom: pageMarginBottom.value,
    pageMarginLeft: pageMarginLeft.value,
    autoNumberingHeadings: autoNumberingHeadings.value,
    showFrontMatter: showFrontMatter.value,
    theme: theme.value === 'default' ? null : theme.value,
    tocTitle: tocTitle.value,
    tocIncludeTopHeading: tocIncludeTopHeading.value
  }

  if (isImage.value) {
    Object.assign(options, {
      imageWidth: imageWidth.value,
      imageScale: imageScale.value,
      imagePadding: imagePadding.value
    })
    if (imageFormat.value === 'jpeg') options.imageQuality = imageQuality.value
  } else if (isHtml.value) {
    Object.assign(options, {
      htmlTitle: htmlTitle.value,
      htmlSidebarOutline: !isUnstyledHtml.value && htmlSidebarOutline.value,
      htmlHeader: htmlHeader.value,
      htmlFooter: htmlFooter.value
    })
  }

  if (fontSettingsOverwrite.value) {
    Object.assign(options, {
      fontSize: fontSize.value,
      lineHeight: lineHeight.value,
      fontFamily: fontFamily.value === 'Default' ? null : fontFamily.value
    })
  }

  if (headerType.value !== 0) {
    Object.assign(options, {
      header: {
        type: headerType.value,
        left: headerTextLeft.value,
        center: headerTextCenter.value,
        right: headerTextRight.value
      }
    })
  }

  if (footerType.value !== 0) {
    Object.assign(options, {
      footer: {
        type: footerType.value,
        left: footerTextLeft.value,
        center: footerTextCenter.value,
        right: footerTextRight.value
      }
    })
  }

  if (headerFooterCustomize.value) {
    Object.assign(options, {
      headerFooterStyled: headerFooterStyled.value,
      headerFooterFontSize: headerFooterFontSize.value
    })
  }

  showExportSettingsDialog.value = false
  bus.emit('export', options)
}

const onSelectChange = (key: string, value: unknown) => {
  const setting = persistableSettings[key]
  if (!setting || typeof setting.value !== typeof value) return
  if (key === 'htmlFormat' && value !== 'styledHtml' && value !== 'html') return
  if (
    key === 'imageQuality' &&
    (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100)
  ) return
  setting.value = value
}

const loadThemesFromDisk = async () => {
  const marktext = (window as unknown as { marktext?: { paths?: { userDataPath?: string } } })
    .marktext
  const userDataPath = paths.userData || marktext?.paths?.userDataPath
  if (!userDataPath) return
  const themeDir = platformPath.join(userDataPath, 'themes/export')

  const isDir = await fileUtils.isDirectory(themeDir)
  if (!isDir) return
  let filenames: string[]
  try {
    filenames = await fileUtils.readdir(themeDir)
  } catch {
    return
  }

  for (const filename of filenames) {
    const fullname = platformPath.join(themeDir, filename)
    if (!/.+\.css$/i.test(filename)) continue
    const isFileEntry = await fileUtils.isFile(fullname)
    if (!isFileEntry) continue
    try {
      const buf = await fileUtils.readFile(fullname)
      const content = buf instanceof Uint8Array ? new TextDecoder('utf-8').decode(buf) : String(buf)
      const match = content.match(/^(?:\/\*+[ \t]*([A-z0-9 -]+)[ \t]*(?:\*+\/|[\n\r])?)/)
      const label = match && match[1] ? match[1] : filename
      themeList.value.push({ value: filename, label })
    } catch (e) {
      console.error('loadThemesFromDisk failed:', e)
    }
  }
}

defineExpose({ showDialog })
</script>

<style scoped>
.print-settings-dialog {
  user-select: none;
}
.row {
  margin-bottom: 8px;
}
.description {
  margin-bottom: 10px;
  white-space: pre-wrap;
  word-break: break-word;
}
.label {
  margin-bottom: 5px;
}
.label ~ div {
  margin-right: 20px;
}
.html-export-text {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
}
.html-export-text label:not(:first-child) {
  margin-top: 4px;
}
.text {
  white-space: pre-wrap;
  word-break: break-word;
}

.button-controlls {
  margin-top: 8px;
  text-align: right;
}

.button-controlls .button-primary {
  font-size: 14px;
}

.el-tab-pane section:first-child {
  margin-top: 0;
}
</style>
<style>
.print-settings-dialog #pane-header .pref-text-box-item .el-input {
  width: 90% !important;
}

.print-settings-dialog .el-dialog__body {
  padding: 0 20px 20px 20px;
}
.print-settings-dialog .pref-select-item .el-select {
  width: 100%;
  max-width: 240px;
}
.print-settings-dialog .el-tabs__content {
  max-height: 350px;
  overflow-x: hidden;
  overflow-y: auto;
}

.print-settings-dialog .el-tabs__content::-webkit-scrollbar:vertical {
  width: 5px;
}
</style>
