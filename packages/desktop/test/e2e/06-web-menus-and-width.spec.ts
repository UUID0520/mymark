import { expect, test } from '@playwright/test'
import {
  type TauriAppHandle,
  attachErrorCollector,
  getUnexpectedErrors,
  launchTauriApp,
  mtExecuteCommand,
  mtSend,
  waitForNewPage
} from './tauriHelpers'

test.describe('06 — Unified Web menus, zh-CN menu translations, and 3-tier content width', () => {
  let app: TauriAppHandle | null = null

  test.afterEach(async() => {
    if (app) {
      await app.close()
      app = null
    }
  })

  test('renders Web app/context menus with localized labels and switches 3-tier editor width live', async() => {
    app = await launchTauriApp({
      preferences: { language: 'zh-CN', theme: 'light' }
    })
    const { browser, page } = app

    const editor = page.locator('.mu-editor')
    await expect(editor).toBeVisible()

    // Sidebar defaults open on the Outline tab with Typora-style two-tab header; no floating outline button.
    const sideBar = page.locator('.side-bar')
    await expect(sideBar).toBeVisible()
    await expect(page.locator('.document-outline')).toHaveCount(0)
    await expect(sideBar.locator('.sidebar-tab.is-active')).toHaveText('大纲')
    await expect(sideBar).toContainText('大纲内容为空')

    // Switch sidebar tab between 文件 and 大纲.
    await sideBar.locator('.sidebar-tab', { hasText: '文件' }).click()
    await expect(sideBar.locator('.sidebar-tab.is-active')).toHaveText('文件')
    await sideBar.locator('.sidebar-tab', { hasText: '大纲' }).click()
    await expect(sideBar.locator('.sidebar-tab.is-active')).toHaveText('大纲')

    // Bottom bar sidebar toggle collapses and restores the sidebar.
    const sidebarToggleBtn = page.locator('.editor-footer-sidebar-toggle')
    await expect(sidebarToggleBtn).toBeVisible()
    await expect(sidebarToggleBtn).toHaveAttribute('aria-pressed', 'true')
    await sidebarToggleBtn.click()
    await expect(sideBar).toBeHidden()
    await expect(sidebarToggleBtn).toHaveAttribute('aria-pressed', 'false')
    await sidebarToggleBtn.click()
    await expect(sideBar).toBeVisible()
    await expect(sidebarToggleBtn).toHaveAttribute('aria-pressed', 'true')

    // Bottom bar Source Code Mode button enters source mode and shows Exit Source Code Mode pill.
    const footerSourceBtn = page.locator('.editor-footer-source-toggle')
    await expect(footerSourceBtn).toBeVisible()
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'false')
    await footerSourceBtn.click()
    await expect(page.locator('.CodeMirror')).toBeVisible()
    await expect(footerSourceBtn).toHaveText('退出源代码模式')
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'true')
    await footerSourceBtn.click()
    await expect(page.locator('.CodeMirror')).toHaveCount(0)
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'false')

    // Default width must be the wider Standard preset (900px + 100px padding = 1000px).
    await expect
      .poll(async() => {
        return await page.evaluate(() =>
          document.querySelector('#editor-width')?.textContent ?? ''
        )
      })
      .toContain('--editor-area-width: calc(100px + 900px);')

    // 1) Top-left hamburger opens the Web application menu (not a native OS menu).
    const menuBtn = page.locator('.frameless-titlebar-menu')
    await expect(menuBtn).toBeVisible()
    await menuBtn.click()

    const rootPanel = page.locator('.web-menu-panel[data-depth="0"]')
    await expect(rootPanel).toBeVisible()
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'true')

    // Hover View -> verify Reading Mode is translated (no raw menu.view.readOnlyMode key).
    const viewItem = rootPanel.locator('.web-menu-item', { hasText: '视图' })
    await viewItem.hover()
    const viewSubmenu = page.locator('.web-menu-panel[data-depth="1"]')
    await expect(viewSubmenu).toBeVisible()
    await expect(viewSubmenu).toContainText('阅读模式')
    await expect(viewSubmenu).not.toContainText('menu.view.readOnlyMode')

    // Hover Edit -> verify Copy As Rich Text is translated (no raw menu.edit.copyAsMarkdown key)
    // and the compact submenu fits cleanly without vertical clipping on typical viewport heights.
    const editItem = rootPanel.locator('.web-menu-item', { hasText: '编辑' })
    await editItem.hover()
    await expect(viewSubmenu).toContainText('复制为富文本')
    await expect(viewSubmenu).not.toContainText('menu.edit.copyAsMarkdown')
    const editMetrics = await viewSubmenu.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        bottom: rect.bottom,
        viewportHeight: window.innerHeight
      }
    })
    expect(editMetrics.bottom).toBeLessThanOrEqual(editMetrics.viewportHeight - 4)
    expect(editMetrics.scrollHeight).toBeLessThanOrEqual(editMetrics.clientHeight + 1)

    // Hover Theme -> verify theme section headers render cleanly without raw mnemonic markers.
    const themeItem = rootPanel.locator('.web-menu-item', { hasText: '主题' })
    await expect(themeItem).toContainText('主题')
    await expect(themeItem).not.toContainText('(&T)')
    await themeItem.hover()
    await expect(viewSubmenu.locator('.web-menu-header').first()).toBeVisible()

    // Escape closes submenu first, then root menu.
    await page.keyboard.press('Escape')
    await expect(viewSubmenu).toHaveCount(0)
    await expect(rootPanel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(rootPanel).toHaveCount(0)
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'false')

    // With followSystemTheme enabled, themes matching the current OS polarity remain selectable.
    await mtSend(page, 'mt::set-user-preference', [{ followSystemTheme: true }])
    await menuBtn.click()
    await expect(rootPanel).toBeVisible()
    await rootPanel.locator('.web-menu-item', { hasText: '主题' }).hover()
    await expect(viewSubmenu).toContainText('已跟随系统外观')
    const enabledThemes = viewSubmenu.locator('.web-menu-item:not(.is-disabled)')
    await expect(enabledThemes.first()).toBeVisible()
    const disabledThemes = viewSubmenu.locator('.web-menu-item.is-disabled')
    await expect(disabledThemes.first()).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // Clicking the hamburger button toggles the menu open and closed cleanly.
    await menuBtn.click()
    await expect(rootPanel).toBeVisible()
    await menuBtn.click()
    await expect(rootPanel).toHaveCount(0)

    // 2) Right-click inside Muya editor opens the unified Web context menu.
    await editor.click()
    await page.keyboard.type('测试右键菜单文本')
    await editor.click({ button: 'right' })

    const cmPanel = page.locator('.web-menu-panel[data-depth="0"]')
    await expect(cmPanel).toBeVisible()
    await expect(cmPanel).toContainText('在前面插入段落')
    await expect(cmPanel).toContainText('在后面插入段落')
    await expect(cmPanel).toContainText('复制为富文本')
    await expect(cmPanel).toContainText('粘贴为纯文本')
    await expect(cmPanel.locator('.web-menu-check')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(cmPanel).toHaveCount(0)

    // Right-click inside CodeMirror Source-Code mode also opens the Web context menu.
    await mtExecuteCommand(page, 'view.source-code-mode')
    const cmEditor = page.locator('.CodeMirror')
    await expect(cmEditor).toBeVisible()
    await cmEditor.click({ button: 'right' })
    await expect(cmPanel).toBeVisible()
    await expect(cmPanel).toContainText('剪切')
    await expect(cmPanel).toContainText('复制')
    await expect(cmPanel).toContainText('粘贴')
    await page.keyboard.press('Escape')
    await expect(cmPanel).toHaveCount(0)
    await mtExecuteCommand(page, 'view.source-code-mode')
    await expect(editor).toBeVisible()

    // 3) Bottom-right word count popover shows summary rows and switches [标准, 宽, 更宽] live.
    const statsTrigger = page.locator('.document-statistics-trigger')
    await statsTrigger.hover()
    const statsPopover = page.locator('.document-statistics-popover')
    await expect(statsPopover).toBeVisible()
    await expect(statsPopover).toContainText('字数统计')
    await expect(statsPopover).toContainText('分钟')
    await expect(statsPopover).toContainText('行')
    await expect(statsPopover).toContainText('词')
    await expect(statsPopover).toContainText('字符')

    const popStandard = statsPopover.getByRole('radio', { name: '标准' })
    const popWide = statsPopover.getByRole('radio', { name: '宽', exact: true })
    const popWider = statsPopover.getByRole('radio', { name: '更宽' })
    await expect(popStandard).toHaveAttribute('aria-checked', 'true')

    await popWide.click()
    await expect(popWide).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: calc(100px + 1160px);')

    await popWider.click()
    await expect(popWider).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: calc(100px + 1440px);')

    // Preferences window mirrors the active preset and syncs changes back.
    await mtExecuteCommand(page, 'file.preferences')
    const prefPage = await waitForNewPage(browser, (p) => p.url().includes('#/preference'), 15_000)
    const prefErrors = attachErrorCollector(prefPage)

    await prefPage.locator('.pref-sidebar .category .item', { hasText: '外观' }).click()
    const widthRow = prefPage.locator('#setting-editorLineWidth')
    await expect(widthRow).toBeVisible()
    await expect(widthRow.getByRole('radio', { name: '更宽' })).toHaveAttribute('aria-checked', 'true')

    await widthRow.getByRole('radio', { name: '标准' }).click()
    await expect(widthRow.getByRole('radio', { name: '标准' })).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: calc(100px + 900px);')

    // About dialog displays the updated 0.0.1-dev version string.
    await mtExecuteCommand(page, 'help.about')
    const aboutDialog = page.locator('.about-dialog .el-dialog')
    await expect(aboutDialog).toBeVisible()
    await expect(aboutDialog).toContainText('v0.0.1-dev')
    await page.keyboard.press('Escape')
    await expect(aboutDialog).toBeHidden()

    const editorErrs = getUnexpectedErrors(app.errors)
    const prefErrs = getUnexpectedErrors(prefErrors)
    expect(editorErrs.pageErrors).toEqual([])
    expect(editorErrs.consoleErrors).toEqual([])
    expect(prefErrs.pageErrors).toEqual([])
    expect(prefErrs.consoleErrors).toEqual([])
  })
})
