import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  type TauriAppHandle,
  chooseWindowsTaskDialog,
  launchTauriApp,
  mtExecuteCommand,
  mtInvoke,
  mtSend,
  removeDirWithRetry,
  tauriInvoke
} from './tauriHelpers'

test.describe('09 — File links and file-tree navigation', () => {
  test.skip(process.platform !== 'win32', 'The native desktop harness uses WebView2')
  let directory = ''
  let app: TauriAppHandle | undefined

  test.beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mymark-file-links-'))
    fs.mkdirSync(path.join(directory, 'Guide'))
    fs.mkdirSync(path.join(directory, 'dist'))
    fs.writeFileSync(path.join(directory, 'Home.md'), '# Home\n\nDrop here.\n')
    fs.writeFileSync(path.join(directory, 'Guide', 'Reference #100%.md'), '# Reference target\n')
    fs.writeFileSync(path.join(directory, '.draft.md'), '# Hidden draft\n')
    fs.writeFileSync(path.join(directory, 'dist', 'excluded.md'), '# Excluded\n')
    fs.writeFileSync(path.join(directory, 'data.csv'), 'field,value\n')
  })

  test.afterEach(async() => {
    await app?.close()
    app = undefined
    if (directory) await removeDirWithRetry(directory)
  })

  test('updates independent visibility filters and opens a nested file from the keyboard', async() => {
    app = await launchTauriApp({ args: [directory, path.join(directory, 'Home.md')], preferences: {
      language: 'en', treeShowHidden: false, treeShowNonMarkdown: false,
      treePathExcludePatterns: ['dist', 'dist/**']
    } })
    const { page } = app
    const tree = page.locator('.project-trees')
    const guide = tree.locator('.folder-name').filter({ hasText: 'Guide' })
    const csv = tree.locator('.side-bar-file').filter({ hasText: 'data.csv' })
    const dotfile = tree.locator('.side-bar-file').filter({ hasText: '.draft.md' })

    await expect(guide).toBeVisible()
    await expect(csv).toHaveCount(0)
    await expect(dotfile).toHaveCount(0)
    await mtInvoke(page, 'mt::preferences::update', [{ treeShowNonMarkdown: true }])
    await expect(csv).toBeVisible()
    await expect(dotfile).toHaveCount(0)
    await mtInvoke(page, 'mt::preferences::update', [{ treeShowHidden: true }])
    await expect(dotfile).toBeVisible()
    await expect(csv).toBeVisible()
    await expect(tree.locator('.folder-name').filter({ hasText: 'dist' })).toHaveCount(0)
    fs.unlinkSync(path.join(directory, 'data.csv'))
    await expect(csv).toHaveCount(0)

    await tree.locator('.project-root').focus()
    await page.keyboard.press('ArrowRight')
    await expect(guide).toHaveClass(/active/)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowDown')
    await expect(tree.locator('.side-bar-file.active')).toContainText('Reference #100%.md')
    await page.keyboard.press('Enter')
    await expect(page.locator('.mu-editor h1')).toContainText('Reference target')
    await expect(tree.locator('input.rename')).toHaveCount(0)
    await tree.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(guide).toHaveClass(/active/)
    await page.keyboard.press('ArrowLeft')
    await expect(tree.locator('.side-bar-file').filter({ hasText: 'Reference #100%.md' })).toHaveCount(0)
  })

  test('drops a relative link and creates a missing link target only after confirmation', async() => {
    const home = path.join(directory, 'Home.md')
    app = await launchTauriApp({ args: [directory, home], preferences: { language: 'en' } })
    const { page } = app
    const tree = page.locator('.project-trees')
    await tree.locator('.folder-name').filter({ hasText: 'Guide' }).click()
    const file = tree.locator('.side-bar-file').filter({ hasText: 'Reference #100%.md' })
    await file.dragTo(page.locator('.mu-editor p').filter({ hasText: 'Drop here.' }))
    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => fs.readFileSync(home, 'utf8')).toContain('Guide/Reference%20%23100%25.md')
    expect(fs.readFileSync(path.join(directory, 'Guide', 'Reference #100%.md'), 'utf8')).toContain('Reference target')

    await mtExecuteCommand(page, 'view.source-code-mode')
    const sourceLine = page.locator('.source-code .CodeMirror-line').filter({ hasText: 'Drop here.' })
    await file.dragTo(sourceLine)
    const box = await sourceLine.boundingBox()
    if (!box) throw new Error('The drop target did not have a visible source line')
    await tauriInvoke(page, 'plugin:event|emit', {
      event: 'mt::tauri-file-drop',
      payload: { paths: [path.join(directory, 'data.csv')], x: box.x + box.width - 2, y: box.y + box.height / 2 }
    })
    await expect(page.locator('.source-code .CodeMirror')).toContainText('[data.csv](data.csv)')
    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => fs.readFileSync(home, 'utf8').match(/Reference%20%23100%25\.md/g)?.length).toBe(2)
    await mtExecuteCommand(page, 'view.source-code-mode')

    const newPath = path.join(directory, 'Next draft.md')
    const payload = { dirname: directory, data: { href: 'Next%20draft.md' } }
    const cancel = chooseWindowsTaskDialog(app.pid, 'Cancel')
    await mtSend(page, 'mt::format-link-click', [payload])
    await cancel
    expect(fs.existsSync(newPath)).toBe(false)

    const create = chooseWindowsTaskDialog(app.pid, 'Create File')
    await mtSend(page, 'mt::format-link-click', [payload])
    await create
    await expect.poll(() => fs.existsSync(newPath)).toBe(true)
    await expect(page.locator('.tabs-container')).toContainText('Next draft')
  })
})
