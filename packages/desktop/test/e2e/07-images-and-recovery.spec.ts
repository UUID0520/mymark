import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  type TauriAppHandle,
  chooseWindowsTaskDialog,
  confirmWindowsSaveDialog,
  createValidPngBuffer,
  launchTauriApp,
  mtExecuteCommand,
  mtInvoke,
  removeDirWithRetry,
  waitForNewPage
} from './tauriHelpers'

test.describe('Document images and draft recovery', () => {
  let app: TauriAppHandle | undefined
  let dir: string
  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymark-recovery-'))
  })
  test.afterEach(async() => {
    await app?.close()
    app = undefined
    await removeDirWithRetry(dir)
  })

  test('filename-assets follows pasted images, rename and Save As', async() => {
    test.skip(process.platform !== 'win32', 'Exercises the Windows Save As dialog')
    const source = path.join(dir, 'ABC.md')
    const renamed = path.join(dir, 'DEF.md')
    const savedAs = path.join(dir, 'GHI.md')
    const image = path.join(dir, 'clipboard.png')
    const pixels = createValidPngBuffer(16, 16)
    fs.writeFileSync(image, pixels)
    fs.writeFileSync(source, '# Report\n\nPaste here.\n')
    app = await launchTauriApp({
      args: [source],
      preferences: { language: 'en', imageInsertAction: 'path', imagePreferRelativeDirectory: true }
    })
    const { browser, page, pid } = app
    await mtExecuteCommand(page, 'file.preferences')
    const preferences = await waitForNewPage(browser, (tab) => tab.url().includes('#/preference'))
    await preferences.locator('.pref-sidebar .category .item', { hasText: 'Images & export' }).click()
    const setting = preferences.locator('#setting-imageRelativeDirectoryName')
    await expect(setting).toContainText('assets')
    await setting.locator('.el-select').click()
    const options = preferences.locator('.el-select-dropdown.pref-dropdown:visible')
    await expect(options.getByRole('option')).toHaveText(['assets', 'filename-assets'])
    await options.getByRole('option', { name: 'filename-assets', exact: true }).click()
    await expect.poll(() => mtInvoke(page, 'mt::preferences::get', [])).toMatchObject({
      imageRelativeDirectoryName: 'filename-assets'
    })
    await preferences.close()

    const editor = page.locator('.mu-editor')
    await editor.getByText('Paste here.', { exact: true }).click()
    await page.keyboard.press('End')
    await editor.evaluate((element, src) => {
      const markdown = '![Clipboard image](clipboard.png)'
      const imageData = JSON.stringify({
        version: 1, markdown, src, documentId: 'another-document.md'
      })
      const escapeAttribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/html', `<img src="${escapeAttribute(src)}" data-marktext-image="${escapeAttribute(imageData)}">`)
      clipboardData.setData('text/plain', markdown)
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
    }, pathToFileURL(image).href)
    await expect(editor.locator('.mu-image-container img')).toHaveJSProperty('naturalWidth', 16)
    const read = (file: string): string => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => read(source)).toContain('ABC-assets/')
    const sourceAssets = path.join(dir, 'ABC-assets')
    const names = fs.readdirSync(sourceAssets)
    expect(names).toHaveLength(1)
    const [name] = names
    expect(fs.readFileSync(path.join(sourceAssets, name))).toEqual(pixels)

    expect(await mtInvoke(page, 'mt::fs::move', [source, renamed])).toBe(true)
    expect(fs.existsSync(sourceAssets)).toBe(false)
    expect(read(renamed)).toContain(`DEF-assets/${name}`)
    await Promise.all([
      confirmWindowsSaveDialog(pid, 15_000, path.basename(savedAs)),
      mtExecuteCommand(page, 'file.save-as')
    ])
    await expect.poll(() => read(savedAs)).toContain(`GHI-assets/${name}`)
    expect(fs.readFileSync(path.join(dir, 'DEF-assets', name))).toEqual(pixels)
    expect(fs.readFileSync(path.join(dir, 'GHI-assets', name))).toEqual(pixels)
    expect(read(renamed)).toContain(`DEF-assets/${name}`)

    await expect(editor.locator('.mu-image-container img')).toHaveAttribute('src', /GHI-assets/)
    await expect(editor).toHaveAttribute('contenteditable', 'true')
    await editor.getByText('Report', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' updated')
    await expect(editor).toContainText('Report updated')
    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => read(savedAs)).toContain('Report updated')
    expect(read(savedAs)).toContain(`GHI-assets/${name}`)

    const copyDir = path.join(dir, 'copies')
    fs.mkdirSync(copyDir)
    const copy = path.join(copyDir, path.basename(savedAs))
    await Promise.all([
      confirmWindowsSaveDialog(pid, 15_000, copy),
      mtExecuteCommand(page, 'file.save-as')
    ])
    await expect.poll(() => read(copy)).toContain(`GHI-assets/${name}`)
    expect(fs.readFileSync(path.join(copyDir, 'GHI-assets', name))).toEqual(pixels)
    await expect(editor.locator('.mu-image-container img')).toHaveAttribute('src', /copies(?:%2f|\/)GHI-assets/i)
  })

  test('renaming a document moves its images and subsequent saves retain the updated link', async() => {
    test.skip(process.platform !== 'win32', 'Exercises Windows native confirmation')
    const src = path.join(dir, 'report.md')
    const dest = path.join(dir, 'summary.md')
    fs.mkdirSync(path.join(dir, 'report.assets'))
    fs.writeFileSync(path.join(dir, 'report.assets', 'fig.png'), createValidPngBuffer())
    fs.writeFileSync(src, 'Report\n\n![figure](report.assets/fig.png)\n')
    app = await launchTauriApp({
      args: [dir, src],
      preferences: { language: 'en', autoSave: false }
    })
    const { page, pid } = app
    const editor = page.locator('.mu-editor')
    await editor.getByText('Report', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' pending')
    const [cancelled] = await Promise.all([
      mtInvoke(page, 'mt::fs::move', [src, dest]),
      chooseWindowsTaskDialog(pid, 'Cancel')
    ])
    expect(cancelled).toBe(false)
    expect(fs.existsSync(dest)).toBe(false)
    expect(fs.existsSync(path.join(dir, 'report.assets', 'fig.png'))).toBe(true)
    await Promise.all([
      mtInvoke(page, 'mt::fs::move', [src, dest]),
      chooseWindowsTaskDialog(pid, 'Move image folder')
    ])
    expect(fs.existsSync(src)).toBe(false)
    expect(fs.existsSync(path.join(dir, 'summary.assets', 'fig.png'))).toBe(true)
    expect(fs.readFileSync(dest, 'utf8')).toBe('Report\n\n![figure](summary.assets/fig.png)\n')
    await expect(editor).toContainText('pending')
    await expect(editor.locator('.mu-image-container img')).toHaveJSProperty('naturalWidth', 16)
    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => fs.readFileSync(dest, 'utf8')).toContain('pending')
    expect(fs.readFileSync(dest, 'utf8')).toContain('summary.assets/fig.png')
  })

  test('dragging into another folder rebases the document without moving shared images', async() => {
    test.skip(process.platform !== 'win32', 'Exercises Windows native confirmation')
    const src = path.join(dir, 'plan.md')
    const dest = path.join(dir, 'archive', 'plan.md')
    const picture = path.join(dir, 'plan.assets', 'graph.png')
    fs.mkdirSync(path.dirname(dest))
    fs.mkdirSync(path.dirname(picture))
    fs.writeFileSync(picture, createValidPngBuffer())
    fs.writeFileSync(src, '# Plan\n\n![graph](plan.assets/graph.png)\n')
    fs.writeFileSync(path.join(dir, 'sibling.md'), '![shared](plan.assets/graph.png)\n')
    app = await launchTauriApp({ args: [dir, src], preferences: { language: 'en' } })
    const { page, pid } = app
    await expect(page.locator('.mu-editor')).toContainText('Plan')
    await page.locator('.side-bar .sidebar-tab').first().click()
    const file = page.locator('.side-bar-file', { hasText: 'plan.md' })
    const folder = page.locator('.side-bar-folder .folder-name', { hasText: 'archive' })
    await expect(file).toBeVisible()
    await expect(folder).toBeVisible()
    await Promise.all([file.dragTo(folder), chooseWindowsTaskDialog(pid, 'Keep images in place')])
    await expect.poll(() => fs.existsSync(dest)).toBe(true)
    await expect
      .poll(() => fs.readFileSync(dest, 'utf8'))
      .toContain('![graph](../plan.assets/graph.png)')
    expect(fs.existsSync(src)).toBe(false)
    expect(fs.existsSync(picture)).toBe(true)
    expect(fs.readFileSync(path.join(dir, 'sibling.md'), 'utf8')).toBe(
      '![shared](plan.assets/graph.png)\n'
    )
    await expect(page.locator('.mu-editor .mu-image-container img')).toHaveJSProperty(
      'naturalWidth',
      16
    )
    await expect(page.locator('.title-bar .save-dot.show')).toHaveCount(0)
    await app.close()
    app = await launchTauriApp({ args: [path.join(dir, 'sibling.md')] })
    await expect(app.page.locator('.mu-editor .mu-image-container img')).toHaveJSProperty(
      'naturalWidth',
      16
    )
    await app.close()
    app = await launchTauriApp({ args: [dest] })
    await expect(app.page.locator('.mu-editor')).toContainText('Plan')
    await expect(app.page.locator('.mu-editor .mu-image-container img')).toHaveJSProperty(
      'naturalWidth',
      16
    )
  })

  test('a blank restart after a crash finds both drafts, saves a copy and opens an untitled tab', async() => {
    const src = path.join(dir, 'report.md')
    fs.writeFileSync(src, 'On disk\n')
    const preferences = { language: 'en', autoSave: false, startUpAction: 'blank' }
    const userDataDir = fs.mkdtempSync(path.join(dir, 'profile-'))
    app = await launchTauriApp({ args: [src], preferences, userDataDir })
    const first = app.page
    await first.locator('.mu-editor').getByText('On disk', { exact: true }).click()
    await first.keyboard.press('End')
    await first.keyboard.type(' modified')
    await mtExecuteCommand(first, 'file.new-tab')
    await expect(first.locator('.mu-editor')).not.toContainText('On disk')
    await first.locator('.mu-editor').click()
    await first.keyboard.type('Untitled recovery text')
    await expect.poll(() => mtInvoke<unknown[]>(first, 'mt::drafts::list')).toHaveLength(2)
    await app.crash()
    fs.writeFileSync(src, 'External edit')
    app = await launchTauriApp({ userDataDir })
    const { page, pid } = app
    await expect(page.locator('.mu-editor')).not.toContainText('Untitled recovery text')
    await expect(page.locator('.mu-editor')).not.toContainText('On disk modified')
    await mtExecuteCommand(page, 'file.recover-drafts')
    const drafts = page.locator('.drafts')
    await expect(drafts.locator('.draft-list button')).toHaveCount(2)
    await drafts.locator('input').fill('report')
    await expect(drafts.locator('pre')).toContainText('On disk modified')
    if (process.platform === 'win32') {
      await Promise.all([
        confirmWindowsSaveDialog(pid),
        drafts.locator('[data-action="save"]').click()
      ])
      await expect(drafts.locator('[role="status"]')).toBeVisible()
      expect(fs.readFileSync(path.join(dir, 'report-recovered.md'), 'utf8')).toContain(
        'On disk modified'
      )
    }
    await drafts.locator('input').fill('untitled')
    await expect(drafts.locator('pre')).toContainText('Untitled recovery text')
    await drafts.locator('[data-action="open"]').click()
    await expect(drafts).toHaveCount(0)
    await expect(page.locator('.mu-editor')).toContainText('Untitled recovery text')
    expect(fs.readFileSync(src, 'utf8')).toBe('External edit')
  })
})
