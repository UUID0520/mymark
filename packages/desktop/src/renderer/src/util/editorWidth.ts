export type EditorWidthPresetId = 'standard' | 'wide' | 'wider'

export interface EditorWidthPreset {
  id: EditorWidthPresetId
  value: string
  labelKey: string
}

// `setEditorWidth` adds 100px horizontal framing padding around the configured value.
export const DEFAULT_EDITOR_LINE_WIDTH = '900px'

export const EDITOR_WIDTH_PRESETS: readonly EditorWidthPreset[] = [
  {
    id: 'standard',
    value: '900px',
    labelKey: 'preferences.editor.textEditor.widthStandard'
  },
  {
    id: 'wide',
    value: '1160px',
    labelKey: 'preferences.editor.textEditor.widthWide'
  },
  {
    id: 'wider',
    value: '1440px',
    labelKey: 'preferences.editor.textEditor.widthWider'
  }
]

export function resolveEditorWidthPreset(value: string): EditorWidthPresetId | null {
  if (value === '' || value === DEFAULT_EDITOR_LINE_WIDTH) {
    return 'standard'
  }

  const matched = EDITOR_WIDTH_PRESETS.find((preset) => preset.value === value)
  return matched ? matched.id : null
}
