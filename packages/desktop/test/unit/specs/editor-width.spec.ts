import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import {
  DEFAULT_EDITOR_LINE_WIDTH,
  EDITOR_WIDTH_PRESETS,
  resolveEditorWidthPreset
} from '@/util/editorWidth'

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const readText = (relativePath: string): string =>
  fs.readFileSync(path.join(desktopRoot, relativePath), 'utf-8')

describe('editorWidth presets and defaults', () => {
  it('defines standard 900px as the default width', () => {
    expect(DEFAULT_EDITOR_LINE_WIDTH).toBe('900px')
  })

  it('exposes three presets in strictly increasing pixel order', () => {
    expect(EDITOR_WIDTH_PRESETS.map((preset) => preset.id)).toEqual([
      'standard',
      'wide',
      'wider'
    ])

    const pixelValues = EDITOR_WIDTH_PRESETS.map((preset) => {
      const match = /^([0-9]+)px$/.exec(preset.value)
      expect(match).not.toBeNull()
      return Number(match?.[1])
    })
    const [standard, wide, wider] = pixelValues
    expect(standard).toBeLessThan(wide ?? 0)
    expect(wide).toBeLessThan(wider ?? 0)
  })

  it('maps empty and preset values accurately and returns null for custom widths', () => {
    expect(resolveEditorWidthPreset('')).toBe('standard')
    expect(resolveEditorWidthPreset('900px')).toBe('standard')
    expect(resolveEditorWidthPreset('1160px')).toBe('wide')
    expect(resolveEditorWidthPreset('1440px')).toBe('wider')

    expect(resolveEditorWidthPreset('80ch')).toBeNull()
    expect(resolveEditorWidthPreset('65%')).toBeNull()
    expect(resolveEditorWidthPreset('1000px')).toBeNull()
  })

  it('sets default editorLineWidth to 900px while preserving legacy schema pattern', () => {
    const preference = JSON.parse(readText('static/preference.json')) as {
      editorLineWidth: string
    }
    const schema = JSON.parse(readText('src/shared/preferences/schema.json')) as {
      editorLineWidth: { default: string; pattern: string }
    }

    expect(preference.editorLineWidth).toBe('900px')
    expect(schema.editorLineWidth.default).toBe('900px')

    const pattern = new RegExp(schema.editorLineWidth.pattern)
    for (const value of ['', '80ch', '60%', '900px', '1160px', '1440px']) {
      expect(pattern.test(value)).toBe(true)
    }
  })

  it('updates --editorAreaWidth fallback to 1000px in index.css and every theme stylesheet', () => {
    const themesDir = path.join(desktopRoot, 'src/renderer/src/assets/themes')
    const themeFiles = fs
      .readdirSync(themesDir)
      .filter((name) => name.endsWith('.theme.css'))
      .sort()
    expect(themeFiles.length).toBeGreaterThan(0)

    const cssFiles = [
      'src/renderer/src/assets/styles/index.css',
      ...themeFiles.map((name) => `src/renderer/src/assets/themes/${name}`)
    ]

    for (const relativePath of cssFiles) {
      const content = readText(relativePath)
      expect(content, relativePath).toContain('--editorAreaWidth: 1000px;')
      expect(content, relativePath).not.toContain('--editorAreaWidth: 750px;')
    }
  })
})
