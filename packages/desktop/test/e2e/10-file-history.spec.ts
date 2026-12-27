import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  confirmWindowsSaveDialog,
  launchTauriApp,
  mtExecuteCommand,
  mtInvoke,
  removeDirWithRetry,
  tauriInvoke,
  type TauriAppHandle,
  waitForNewPage
} from './tauriHelpers'

test.describe('Document and file operation history', () => {
  let app: TauriAppHandle | undefined
  let dir: string

  test.skip(process.platform !== 'win32', 'Exercises the native WebView2 app')

  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymark-file-history-'))
  })

  test.afterEach(async() => {
    await app?.close()
    app = undefined
    await removeDirWithRetry(dir)
  })

  test('reopens saved tabs in reverse order and writes a copy of the active edits', async() => {
    const names = ['first', 'second', 'third']
    const paths = names.map((name) => path.join(dir, `${name}.md`))
    paths.forEach((pathname, index) => fs.writeFileSync(pathname, `${names[index]}\n`))
    app = await launchTauriApp({ args: paths, preferences: { language: 'en', autoSave: false } })
    const { page, pid } = app
    const tabs = page.locator('.tabs-container li')
    await expect(tabs).toHaveText(['first.md', 'second.md', 'third.md'])
    if (!(await tabs.first().isVisible())) await mtExecuteCommand(page, 'view.toggle-tabbar')
    for (const name of ['second.md', 'third.md']) {
      const tab = tabs.filter({ hasText: name })
      await tab.click()
      await mtExecuteCommand(page, 'file.close-tab')
      await expect(tab).toHaveCount(0)
    }

    await page.keyboard.press('Control+Alt+Shift+T')
    await expect(tabs).toHaveText(['first.md', 'third.md'])
    await mtExecuteCommand(page, 'file.reopen-closed-document')
    await expect(tabs).toHaveText(['first.md', 'second.md', 'third.md'])
    await expect(page.locator('.tabs-container li.active')).toHaveText('second.md')

    const editor = page.locator('.mu-editor')
    await editor.getByText('second', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' unsaved')
    await mtExecuteCommand(page, 'file.save-copy')
    await confirmWindowsSaveDialog(pid)
    const copy = path.join(dir, 'second copy.md')
    await expect.poll(() => fs.existsSync(copy) && fs.readFileSync(copy, 'utf8')).toContain('second unsaved')
    expect(fs.readFileSync(paths[1], 'utf8')).toBe('second\n')
    await expect(tabs).toHaveCount(3)
    await expect(page.locator('.tabs-container li.active')).toHaveText('second.md')
    await expect(page.locator('.tabs-container li.active')).toHaveClass(/unsaved/)
  })

  test('lists editor windows and activates them from the Window menu commands', async() => {
    const pathname = path.join(dir, 'first.md')
    fs.writeFileSync(pathname, 'First window\n')
    app = await launchTauriApp({ args: [pathname], preferences: { language: 'en' } })
    const { page, browser } = app
    await mtExecuteCommand(page, 'file.new-window')
    const second = await waitForNewPage(browser, (candidate) => candidate !== page && candidate.url() !== 'about:blank')
    const menu = await tauriInvoke<Array<{ id: string; submenu?: Array<{ id?: string; label: string }> }>>(
      page, 'mt_get_application_menu_template'
    )
    const windows = menu.find(({ id }) => id === 'window')?.submenu?.filter(
      (item): item is { id: string; label: string } => item.id?.startsWith('window.activate:') === true
    ) ?? []
    expect(windows).toHaveLength(2)
    expect(windows[0].label).toBe('first.md')
    await mtExecuteCommand(second, windows[0].id)
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
    await page.keyboard.press('Control+Shift+F6')
    await expect.poll(() => second.evaluate(() => document.hasFocus())).toBe(true)
  })

  test('undo restores the file pathname while preserving the open draft', async() => {
    const original = path.join(dir, 'draft.md')
    const moved = path.join(dir, 'renamed.md')
    fs.writeFileSync(original, 'Draft\n')
    app = await launchTauriApp({ args: [original], preferences: { language: 'en', autoSave: false } })
    const { page } = app
    const editor = page.locator('.mu-editor')
    await editor.getByText('Draft', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' unsaved')
    expect(await mtInvoke(page, 'mt::fs::move', [original, moved])).toBe(true)
    await expect(page.locator('.tabs-container li.active')).toHaveText('renamed.md')
    await mtExecuteCommand(page, 'file.undo-file-operation')
    await expect(page.locator('.tabs-container li.active')).toHaveText('draft.md')
    await expect(page.locator('.tabs-container li.active')).toHaveClass(/unsaved/)
    await expect(editor).toContainText('Draft unsaved')
    expect(fs.readFileSync(original, 'utf8')).toBe('Draft\n')
    expect(fs.existsSync(moved)).toBe(false)
  })
})
