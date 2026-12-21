export type EditorWidthPresetId = 'standard' | 'wide' | 'full'

export interface EditorWidthPreset {
  id: EditorWidthPresetId
  value: string
  labelKey: string
}

// `setEditorWidth` adds 100px horizontal framing padding around bounded pixel values.
export const DEFAULT_EDITOR_LINE_WIDTH = '1160px'

export const EDITOR_WIDTH_PRESETS: readonly EditorWidthPreset[] = [
  {
    id: 'standard',
    value: '1160px',
    labelKey: 'preferences.editor.textEditor.widthStandard'
  },
  {
    id: 'wide',
    value: '1440px',
    labelKey: 'preferences.editor.textEditor.widthWide'
  },
  {
    id: 'full',
    value: '100%',
    labelKey: 'preferences.editor.textEditor.widthFull'
  }
]

export function resolveEditorWidthPreset(value: string): EditorWidthPresetId | null {
  if (value === '' || value === DEFAULT_EDITOR_LINE_WIDTH) {
    return 'standard'
  }

  const matched = EDITOR_WIDTH_PRESETS.find((preset) => preset.value === value)
  return matched ? matched.id : null
}
