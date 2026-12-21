import {
  THEME_STYLE_ID,
  COMMON_STYLE_ID,
  DEFAULT_CODE_FONT_FAMILY,
  oneDarkThemes,
  railscastsThemes
} from '../config'
import { getCachedThemeCss, loadThemeCss } from './themeColor'
import { isLinux } from './index'

const LIGHT_THEME_CSS =
  ':root {\n  --link-color: var(--linkColor);\n  --blockquote-border-color: var(--blockquoteBorderColor);\n}'

const patchTheme = (css: string): string => {
  return `@media not print {\n${css}\n}`
}

const getEmojiPickerPatch = (): string => {
  return isLinux
    ? '.mu-emoji-picker section .emoji-wrapper .item span { font-family: sans-serif, "Noto Color Emoji"; }'
    : ''
}

const EDITOR_WIDTH_STYLE_ID = 'editor-width'
const CUSTOM_STYLE_ID = 'custom-styles'

let themeRequestId = 0

const getHeadChild = (id: string): HTMLStyleElement | null => {
  const el = document.querySelector(`#${id}`) as HTMLStyleElement | null
  return el && el.parentElement === document.head ? el : null
}

const isPrecedingInDocument = (target: Node, reference: Node): boolean =>
  Boolean(reference.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING)

export const addThemeStyle = (theme: string): void => {
  const requestId = ++themeRequestId
  const isCmRailscasts = railscastsThemes.includes(theme)
  const isCmOneDark = oneDarkThemes.includes(theme)
  const isDarkTheme = isCmOneDark || isCmRailscasts
  let themeStyleEle = document.querySelector(`#${THEME_STYLE_ID}`) as HTMLStyleElement | null
  if (!themeStyleEle) {
    themeStyleEle = document.createElement('style')
    themeStyleEle.id = THEME_STYLE_ID
    const anchor = getHeadChild(EDITOR_WIDTH_STYLE_ID) ?? getHeadChild(CUSTOM_STYLE_ID)
    if (anchor) {
      document.head.insertBefore(themeStyleEle, anchor)
    } else {
      document.head.appendChild(themeStyleEle)
    }
  } else {
    const widthStyleEle = getHeadChild(EDITOR_WIDTH_STYLE_ID)
    if (widthStyleEle && isPrecedingInDocument(widthStyleEle, themeStyleEle)) {
      themeStyleEle.after(widthStyleEle)
    }
  }

  if (theme === 'light') {
    themeStyleEle.innerHTML = patchTheme(LIGHT_THEME_CSS)
  } else {
    const cached = getCachedThemeCss(theme)
    if (cached !== undefined) {
      themeStyleEle.innerHTML = patchTheme(cached)
    } else {
      const targetEl = themeStyleEle
      void loadThemeCss(theme).then((css) => {
        if (requestId !== themeRequestId || css === null) return
        targetEl.innerHTML = patchTheme(css)
      })
    }
  }

  // workaround: use dark icons
  document.body.classList.remove('dark')
  if (isDarkTheme) {
    document.body.classList.add('dark')
  }

  const cm = document.querySelector('.CodeMirror')
  if (cm) {
    cm.classList.remove('cm-s-default')
    cm.classList.remove('cm-s-one-dark')
    cm.classList.remove('cm-s-railscasts')
    if (isCmOneDark) {
      cm.classList.add('cm-s-one-dark')
    } else if (isCmRailscasts) {
      cm.classList.add('cm-s-railscasts')
    } else {
      cm.classList.add('cm-s-default')
    }
  }
}

export const setEditorWidth = (value: string): void => {
  let result = ''
  if (value && /^[0-9]+(?:ch|px|%)$/.test(value)) {
    // Full width fills the right content pane directly; bounded widths add 100px framing padding.
    const width = value === '100%' ? '100%' : `calc(100px + ${value})`
    result = `:root { --editorAreaWidth: ${width}; --editor-area-width: ${width}; }`
  }
  let styleEle = document.querySelector(`#${EDITOR_WIDTH_STYLE_ID}`) as HTMLStyleElement | null
  if (!styleEle) {
    styleEle = document.createElement('style')
    styleEle.setAttribute('id', EDITOR_WIDTH_STYLE_ID)
    const customStyleEle = getHeadChild(CUSTOM_STYLE_ID)
    if (customStyleEle) {
      document.head.insertBefore(styleEle, customStyleEle)
    } else {
      document.head.appendChild(styleEle)
    }
  }

  // Keep `#editor-width` after `#ag-theme` so non-light themes' 1260px fallback cannot override user presets.
  const themeStyleEle = getHeadChild(THEME_STYLE_ID)
  if (themeStyleEle && isPrecedingInDocument(styleEle, themeStyleEle)) {
    themeStyleEle.after(styleEle)
  }

  styleEle.innerHTML = result
}

export interface CommonStyleOptions {
  codeFontFamily: string
  codeFontSize: number | string
  hideScrollbar?: boolean
  [key: string]: unknown
}

export const addCommonStyle = (options: CommonStyleOptions): void => {
  const { codeFontFamily, codeFontSize, hideScrollbar } = options
  const resolvedCodeFont = codeFontFamily
    ? `${codeFontFamily}, ${DEFAULT_CODE_FONT_FAMILY}`
    : DEFAULT_CODE_FONT_FAMILY
  let sheet = document.querySelector(`#${COMMON_STYLE_ID}`) as HTMLStyleElement | null
  if (!sheet) {
    sheet = document.createElement('style')
    sheet.id = COMMON_STYLE_ID
    document.head.appendChild(sheet)
  }

  let scrollbarStyle = ''
  if (hideScrollbar) {
    scrollbarStyle = '::-webkit-scrollbar {display: none;}'
  }

  sheet.innerHTML = `${scrollbarStyle}
.CodeMirror {
font-family: ${resolvedCodeFont};
font-size: ${codeFontSize}px;
}

${getEmojiPickerPatch()}
`
}

export interface CustomStyleOptions {
  customCss?: string
  [key: string]: unknown
}

export const addCustomStyle = (options: CustomStyleOptions): void => {
  const { customCss } = options
  if (!customCss) {
    document.querySelector(`#${CUSTOM_STYLE_ID}`)?.remove()
    return
  }

  let customStyleEle = document.querySelector(`#${CUSTOM_STYLE_ID}`) as HTMLStyleElement | null
  if (!customStyleEle) {
    customStyleEle = document.createElement('style')
    customStyleEle.id = CUSTOM_STYLE_ID
    document.head.appendChild(customStyleEle)
  }
  customStyleEle.innerHTML = customCss
}

export interface AddStylesOptions extends CommonStyleOptions {
  theme: string
}

// Append common sheet and theme at the end of head - order is important.
export const addStyles = (options: AddStylesOptions): void => {
  const { theme } = options
  addThemeStyle(theme)
  addCommonStyle(options)
}
