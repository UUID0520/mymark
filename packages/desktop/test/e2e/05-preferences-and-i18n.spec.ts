import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type TauriAppHandle,
  attachErrorCollector,
  getUnexpectedErrors,
  launchTauriApp,
  mtExecuteCommand,
  mtSend,
  waitForNewPage
} from './tauriHelpers'

interface ThemeDomState {
  hasDarkClass: boolean
  themeCss: string
}

const readThemeDomState = async(page: TauriAppHandle['page']): Promise<ThemeDomState> =>
  await page.evaluate(() => ({
    hasDarkClass: document.body.classList.contains('dark'),
    themeCss: document.querySelector('#ag-theme')?.textContent ?? ''
  }))

test.describe('05 — Preferences window, language selector (en / zh-CN), and live theme switching', () => {
  let app: TauriAppHandle | null = null

  test.afterEach(async() => {
    if (app) {
      await app.close()
      app = null
    }
  })

  test('opens Preferences window, validates 2-language dropdown, toggles zh-CN/en and themes live', async() => {
    app = await launchTauriApp({ preferences: { language: 'en' } })
    const { browser, page: editorPage } = app

    await expect(editorPage.locator('.mu-editor')).toBeVisible()
    await expect(editorPage.locator('.frameless-titlebar-menu')).toHaveAttribute(
      'aria-label',
      'Application Menu'
    )

    // Open Preferences window and attach via CDP.
    await mtExecuteCommand(editorPage, 'file.preferences')
    const prefPage = await waitForNewPage(browser, (p) => p.url().includes('#/preference'), 15_000)
    const prefErrors = attachErrorCollector(prefPage)

    await expect(prefPage.locator('.pref-sidebar h3.title')).toHaveText('Preferences')
    await expect(prefPage.locator('#setting-language')).toBeVisible()

    // Inspect Language dropdown in General preferences — must contain ONLY English and 简体中文.
    const languageSelect = prefPage.locator('#setting-language .el-select')
    await languageSelect.click()

    const visibleDropdown = prefPage.locator('.el-select-dropdown.pref-dropdown:visible')
    await expect(visibleDropdown).toBeVisible()
    const optionItems = visibleDropdown.locator('li.el-select-dropdown__item')
    await expect(optionItems).toHaveCount(2)
    const optionLabels = (await optionItems.allInnerTexts()).map((s) => s.trim())
    expect(optionLabels).toEqual(['English', '简体中文'])

    // Switch to Simplified Chinese (zh-CN) and verify both Preferences and Editor update.
    await optionItems.filter({ hasText: '简体中文' }).click()

    await expect(prefPage.locator('.pref-sidebar h3.title')).toHaveText('偏好设置')
    const zhCategories = (await prefPage.locator('.pref-sidebar .category .item').allInnerTexts()).map(
      (s) => s.trim()
    )
    expect(zhCategories).toEqual(expect.arrayContaining(['通用', '外观', '编辑', '文件与保存']))
    await expect(editorPage.locator('.frameless-titlebar-menu')).toHaveAttribute(
      'aria-label',
      '应用程序菜单'
    )

    // Switch back to English (en) and verify clean restoration across both windows.
    await languageSelect.click()
    await expect(visibleDropdown).toBeVisible()
    await visibleDropdown.locator('li.el-select-dropdown__item', { hasText: 'English' }).click()

    await expect(prefPage.locator('.pref-sidebar h3.title')).toHaveText('Preferences')
    const enCategories = (await prefPage.locator('.pref-sidebar .category .item').allInnerTexts()).map(
      (s) => s.trim()
    )
    expect(enCategories).toEqual(expect.arrayContaining(['General', 'Appearance', 'Editing']))
    await expect(editorPage.locator('.frameless-titlebar-menu')).toHaveAttribute(
      'aria-label',
      'Application Menu'
    )

    // Theme switching: dark -> graphite -> light.
    await mtSend(editorPage, 'mt::set-user-preference', [
      { followSystemTheme: false, theme: 'dark' }
    ])
    await expect
      .poll(async() => (await readThemeDomState(editorPage)).hasDarkClass, { timeout: 10_000 })
      .toBe(true)
    await expect
      .poll(async() => (await readThemeDomState(prefPage)).hasDarkClass, { timeout: 10_000 })
      .toBe(true)

    const darkEditorState = await readThemeDomState(editorPage)
    const darkPrefState = await readThemeDomState(prefPage)
    expect(darkEditorState.themeCss.length).toBeGreaterThan(200)
    expect(darkPrefState.themeCss.length).toBeGreaterThan(200)

    await mtSend(editorPage, 'mt::set-user-preference', [{ theme: 'graphite' }])
    await expect
      .poll(
        async() => {
          const state = await readThemeDomState(editorPage)
          return !state.hasDarkClass && state.themeCss !== darkEditorState.themeCss
        },
        { timeout: 10_000 }
      )
      .toBe(true)
    await expect
      .poll(
        async() => {
          const state = await readThemeDomState(prefPage)
          return !state.hasDarkClass && state.themeCss !== darkPrefState.themeCss
        },
        { timeout: 10_000 }
      )
      .toBe(true)

    const graphiteEditorState = await readThemeDomState(editorPage)
    expect(graphiteEditorState.themeCss.length).toBeGreaterThan(200)

    await mtSend(editorPage, 'mt::set-user-preference', [{ theme: 'light' }])
    await expect
      .poll(
        async() => {
          const state = await readThemeDomState(editorPage)
          return !state.hasDarkClass && state.themeCss.includes('--link-color: var(--linkColor)')
        },
        { timeout: 10_000 }
      )
      .toBe(true)
    await expect
      .poll(
        async() => {
          const state = await readThemeDomState(prefPage)
          return !state.hasDarkClass && state.themeCss.includes('--link-color: var(--linkColor)')
        },
        { timeout: 10_000 }
      )
      .toBe(true)

    const editorErrs = getUnexpectedErrors(app.errors)
    const prefErrs = getUnexpectedErrors(prefErrors)
    expect(editorErrs.pageErrors).toEqual([])
    expect(editorErrs.consoleErrors).toEqual([])
    expect(prefErrs.pageErrors).toEqual([])
    expect(prefErrs.consoleErrors).toEqual([])
  })

  test('changing reading speed updates the live estimate and persists the preference', async() => {
    const fixture = test.info().outputPath('fixture')
    mkdirSync(fixture, { recursive: true })
    const file = join(fixture, 'reading-speed.md')
    writeFileSync(file, `${Array.from({ length: 600 }, () => 'word').join(' ')}\n`)
    app = await launchTauriApp({ args: [file], preferences: { language: 'en' } })
    const { page, browser, userDataDir } = app
    const trigger = page.locator('.document-statistics-trigger')
    const values = page.locator('.document-statistics-popover .document-statistics__summary-value')
    await trigger.hover()
    await expect(values.first()).toHaveText('3')
    await expect(values.nth(2)).toHaveText('600')

    await mtExecuteCommand(page, 'file.preferences')
    const preferences = await waitForNewPage(browser, (target) => target.url().includes('#/preference'))
    await preferences.locator('.pref-sidebar .category .item', { hasText: 'Appearance' }).click()
    const speed = preferences.locator('#setting-readingSpeed').getByRole('spinbutton')
    await expect(speed).toHaveValue('200')
    await speed.fill('300')
    await speed.press('Tab')
    await expect
      .poll(() => JSON.parse(readFileSync(join(userDataDir, 'preferences.json'), 'utf8')).readingSpeed)
      .toBe(300)

    await preferences.close()
    await page.bringToFront()
    await trigger.hover()
    await expect(values.first()).toHaveText('2')
    await expect(values.nth(2)).toHaveText('600')
  })
})
