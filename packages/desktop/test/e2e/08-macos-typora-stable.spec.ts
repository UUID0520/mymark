import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createValidPngBuffer } from './tauriHelpers'

// Build with `tauri build --debug --bundles app --config` using the identifier
// com.mymark.stable-e2e so the single-instance handler keeps personal windows out of the test.
const macApp = process.env.MYMARK_MAC_APP
const driver = fileURLToPath(new URL('./macStableEditor.swift', import.meta.url))
test.skip(process.platform !== 'darwin' || !macApp, 'Requires the isolated macOS MyMark bundle')

const nativeEdit = (
  scenario:
    | 'table'
    | 'source'
    | 'outline'
    | 'document-toc'
    | 'pdf'
    | 'html'
    | 'move-blocks'
    | 'table-commands'
    | 'delete-ranges'
    | 'quick-open'
    | 'refresh-folder'
    | 'reading-speed'
    | 'image-document-directory'
    | 'image-global-directory',
  markdown: string,
  projectFiles?: Record<string, string | Buffer>
): string => {
  if (!macApp) throw new Error('Set MYMARK_MAC_APP to the isolated MyMark bundle')
  const testInfo = test.info()
  const profile = testInfo.outputPath('profile')
  const file = projectFiles
    ? testInfo.outputPath('project', 'Stable editor.md')
    : testInfo.outputPath('Stable editor.md')
  mkdirSync(profile, { recursive: true })
  if (scenario === 'reading-speed') {
    writeFileSync(join(profile, 'preferences.json'), JSON.stringify({ readingSpeed: 299 }))
  }
  if (scenario === 'image-document-directory' || scenario === 'image-global-directory') {
    writeFileSync(join(profile, 'preferences.json'), JSON.stringify({
      imageInsertAction: 'folder',
      imagePreferRelativeDirectory: true,
      imageRelativeDirectoryBase: 'file',
      imageRelativeDirectoryName: 'assets'
    }))
  }
  if (projectFiles) {
    mkdirSync(dirname(file), { recursive: true })
    for (const [name, content] of Object.entries(projectFiles)) {
      const target = join(dirname(file), name)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    }
  }
  writeFileSync(file, markdown)
  return execFileSync('swift', [driver, macApp, file, profile, scenario], {
    encoding: 'utf8',
    timeout: 45_000
  })
}

test('native macOS renders Typora flow and saves a row added from the last cell', () => {
  const saved = nativeEdit(
    'table',
    [
      '# Stable editor',
      '',
      '| Name | Count |',
      '| --- | ---: |',
      '| Pear | 3 |',
      '',
      'After the table.',
      '',
      '```flow',
      'st=>start: Native start',
      'e=>end: Native end',
      'st->e',
      '```',
      ''
    ].join('\n')
  )

  expect(saved).toMatch(/\|\s*Pear\s*\|\s*3\s*\|\n\|\s*Apple\s*\|\s*\|\n\nAfter the table\./)
  expect(saved).toContain('```flow\nst=>start: Native start\ne=>end: Native end\nst->e\n```')
})

const sampleTable = ['| Name | Count |', '| --- | ---: |', '| Pear | 3 |', '| Apple | 5 |']

test('native macOS saves styled and unstyled HTML and the exported outline navigates', async() => {
  const markdown = [
    '# Export guide',
    '',
    'Opening content.',
    '',
    ...sampleTable,
    '',
    'A paragraph testing the exported page scroll.\n\n'.repeat(48),
    '## Later section',
    '',
    '[Public reference](https://example.com/reference)',
    ''
  ].join('\n')
  nativeEdit('html', markdown)

  const testInfo = test.info()
  expect(readFileSync(testInfo.outputPath('Stable editor.md'), 'utf8')).toBe(markdown)
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_USE_BUNDLED_CHROMIUM ? undefined : 'chrome'
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1180, height: 770 } })
    const styledFile = pathToFileURL(testInfo.outputPath('Styled export.html')).href
    await page.goto(styledFile)
    const outline = page.getByRole('navigation', { name: '大纲' })
    await expect(outline).toBeVisible()
    await expect(page.locator('head style').first()).toBeAttached()
    await expect(page.locator('.export-page-header')).toHaveText('Edition & Reference')
    await expect(page.locator('.export-page-footer')).toHaveText('Copyright 2026')
    const target = page.getByRole('heading', { name: 'Later section' })
    await expect(target).not.toBeInViewport()
    await outline.getByRole('link', { name: 'Later section' }).click()
    await expect(page).toHaveURL(`${styledFile}#later-section`)
    await expect(target).toBeInViewport()

    await page.goto(pathToFileURL(testInfo.outputPath('Unstyled export.html')).href)
    await expect(page.locator('head style, head link[rel="stylesheet"], nav.export-outline')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Export guide' })).toHaveAttribute('id', 'export-guide')
    await expect(page.getByRole('cell', { name: 'Pear' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Public reference' })).toHaveAttribute('href', 'https://example.com/reference')
    await expect(page.locator('.export-page-header')).toHaveText('Edition & Reference')
    await expect(page.locator('.export-page-footer')).toHaveText('Copyright 2026')
  } finally {
    await browser.close()
  }
})

test('native macOS moves a paragraph, a nested list item and a data row using Option and arrows', () => {
  const saved = nativeEdit(
    'move-blocks',
    [
      'Background',
      '',
      'Conclusion',
      '',
      'Plan',
      '',
      '- Order',
      '- Ship',
      '  - Print label',
      '',
      ...sampleTable,
      ''
    ].join('\n')
  )

  expect(saved).toContain('Background\n\nPlan\n\nCon!clusion')
  expect(saved).toMatch(/^- Ship\n {2,4}- Print label\n- Order$/m)
  expect(saved).toMatch(
    /\|\s*Name\s*\|\s*Count\s*\|\n[^\n]+\n\|\s*Apple\s*\|\s*5\s*\|\n\|\s*Pear\s*\|\s*3\s*\|/
  )
})

test('native macOS selects a cell and a row with shortcuts and edits the right-clicked cell', () => {
  const saved = nativeEdit(
    'table-commands',
    [...sampleTable, '', 'After the table.', ''].join('\n')
  )

  expect(saved).toMatch(
    /\|\s*Name\s*\|[ \t]*\|\n[^\n]+\n\|\s*Pear\s*\|[ \t]*\|\n\|[ \t]*\|[ \t]*\|/
  )
  expect(saved).toContain('\n\nAfter the table.\n')
})

test('native macOS deletes a sentence, code line, formula line and data row with one shortcut', () => {
  const saved = nativeEdit(
    'delete-ranges',
    [
      '甲完成了。乙待确认。丙已发布。',
      '',
      '```txt',
      'top',
      'middle',
      'bottom',
      '```',
      '',
      'Formula follows.',
      '',
      '$$',
      'a +',
      'b +',
      'c',
      '$$',
      '',
      ...sampleTable,
      ''
    ].join('\n')
  )

  expect(saved).toContain('甲完成了。丙已发布。')
  expect(saved).toContain('```txt\ntop\nbottom\n```')
  expect(saved).toContain('$$\na +\nc\n$$')
  expect(saved).toMatch(/\|\s*Name\s*\|\s*Count\s*\|\n[^\n]+\n\|\s*Pear\s*\|\s*3\s*\|/)
  expect(saved).not.toContain('Apple')
})

test('native macOS quick open ranks exact names and opens a project file by ordered letters', () => {
  nativeEdit('quick-open', 'Quick Open starting document.\n', {
    'Read.md': 'Quick Open exact result.\n',
    'README.md': 'Quick Open README result.\n',
    'R-e-a-d guide.md': 'Quick Open gapped read result.\n',
    'R-d-M-e guide.md': 'Quick Open gapped rdme result.\n'
  })
})

test('native macOS refreshes a folder while keeping its expanded rows and the unsaved document', () => {
  const saved = nativeEdit('refresh-folder', 'Active draft.\n', {
    'open-folder/visible-child.md': 'Visible child.\n',
    'closed-folder/collapsed-child.md': 'Collapsed child.\n'
  })
  expect(saved).toBe('Active draft. Pending edit.\n')
})

test('native macOS keeps the scrolled section and the offscreen caret on first source entry', () => {
  const markdown = Array.from({ length: 35 }, (_, i) => {
    const index = String(i + 1).padStart(2, '0')
    return `## Section ${index}\n\nViewport line ${index}.\n\n`
  }).join('')
  const saved = nativeEdit('source', markdown)

  expect(saved.split('## Section 02')[0]).toContain('AnchorText')
  expect(saved).toContain('## Section 20\n\nViewport line 20.')
})

test('native macOS updates the document estimate when reading speed changes', () => {
  const paragraph = Array.from({ length: 100 }, () => 'word').join(' ')
  nativeEdit('reading-speed', `${Array.from({ length: 6 }, () => paragraph).join('\n\n')}\n`)
})

const imageDirectories = [
  { scenario: 'image-document-directory', folder: 'tutorial.assets' },
  { scenario: 'image-global-directory', folder: 'assets' }
] as const

for (const { scenario, folder } of imageDirectories) {
  test(`native macOS copies a local image to ${folder} and saves its link`, () => {
    const source = createValidPngBuffer()
    const metadata = scenario === 'image-document-directory'
      ? '---\ntypora-copy-images-to: tutorial.assets\n---\n\n'
      : ''
    const saved = nativeEdit(scenario, `${metadata}Insert local image.\n`, {
      'source.png': source
    })
    const project = test.info().outputPath('project')
    const files = readdirSync(join(project, folder))
    expect(files).toHaveLength(1)
    expect(readFileSync(join(project, folder, files[0]))).toEqual(source)
    expect(readFileSync(join(project, 'source.png'))).toEqual(source)
    expect(saved).toContain(`](${folder}/${files[0]})`)
    if (metadata) {
      expect(saved).toContain('typora-copy-images-to: tutorial.assets')
      expect(existsSync(join(project, 'assets'))).toBe(false)
    }
  })
}

test('native macOS filters the outline and jumps to the second result using the keyboard', () => {
  const preamble = Array.from(
    { length: 26 },
    (_, i) => `## Section ${i + 1}\n\nFiller text.\n\n`
  ).join('')
  nativeEdit(
    'outline',
    [
      '# Guide',
      '',
      preamble,
      '## Deployment online',
      '',
      'Online result marker.',
      '',
      '## Deployment offline',
      '',
      'Offline result marker.',
      ''
    ].join('\n')
  )
})

test('native macOS inserts a body TOC and follows its entries to edit a heading', () => {
  const saved = nativeEdit(
    'document-toc',
    [
      'Directory fixture.',
      '',
      '# Native guide',
      '',
      'Viewport fixture paragraph.\n\n'.repeat(40),
      '## Native deployment',
      '',
      'Last paragraph.',
      ''
    ].join('\n')
  )
  expect(saved).toContain('Directory fixture.\n\n[TOC]\n\n# Native guide')
  expect(saved).toContain('## Revised Native deployment\n\nLast paragraph.')
  expect(saved.match(/^\[TOC\]$/gm)).toHaveLength(1)
})

test('native macOS saves an A4 PDF with all pages from the export dialog', () => {
  nativeEdit(
    'pdf',
    [
      '# PDF export verification',
      '',
      '[TOC]',
      '',
      '[Reference](https://example.com/reference)',
      '',
      'Pagination sample paragraph.\n\n'.repeat(135),
      '## Last page content',
      '',
      'The final section must be present.',
      ''
    ].join('\n')
  )
})
