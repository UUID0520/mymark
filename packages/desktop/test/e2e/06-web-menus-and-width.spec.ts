import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import desktopPackage from '../../package.json' with { type: 'json' }
import {
  type TauriAppHandle,
  attachErrorCollector,
  getUnexpectedErrors,
  launchTauriApp,
  mtExecuteCommand,
  mtSend,
  removeDirWithRetry,
  sleep,
  waitForNewPage
} from './tauriHelpers'

test.describe('06 — Unified Web menus, zh-CN menu translations, and 3-tier content width', () => {
  let app: TauriAppHandle | null = null
  let tempDir = ''

  test.afterEach(async() => {
    if (app) {
      await app.close()
      app = null
    }
    if (tempDir) {
      await removeDirWithRetry(tempDir)
      tempDir = ''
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

    const footer = page.locator('.editor-footer-bar')
    const footerMenuButtons = footer.locator('button[aria-haspopup="menu"]')
    const footerSettingsBtn = footer.getByRole('button', { name: '设置', exact: true })
    const rootPanel = page.locator('.web-menu-panel[data-depth="0"]')
    await expect(footerMenuButtons).toHaveCount(8)
    expect(await footerMenuButtons.evaluateAll((buttons) => buttons.map((button) => button.ariaLabel)))
      .toEqual(['文件', '编辑', '段落', '格式', '窗口', '主题', '视图', '帮助'])

    const footerFileBtn = footer.getByRole('button', { name: '文件', exact: true })
    await footerFileBtn.click()
    await expect(rootPanel).toContainText('新建标签页')
    await expect(footerFileBtn).toHaveAttribute('aria-expanded', 'true')
    const panelBounds = await rootPanel.boundingBox()
    const buttonBounds = await footerFileBtn.boundingBox()
    if (!panelBounds || !buttonBounds) throw new Error('Expected the File button and menu to be visible')
    expect(panelBounds.y + panelBounds.height).toBeLessThan(buttonBounds.y)
    await page.keyboard.press('Escape')
    await expect(rootPanel).toHaveCount(0)

    // Bottom bar Source Code Mode button enters source mode and shows Exit Source Code Mode pill.
    const footerSourceBtn = page.locator('.editor-footer-source-toggle')
    await expect(footerSourceBtn).toBeVisible()
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'false')
    await footerSourceBtn.click()
    await expect(page.locator('.CodeMirror')).toBeVisible()
    await expect(footerSourceBtn).toHaveText('退出源代码模式')
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(footerFileBtn).toBeVisible()
    await expect(sidebarToggleBtn).toBeVisible()
    await footerSourceBtn.click()
    await expect(page.locator('.CodeMirror')).toHaveCount(0)
    await expect(footerSourceBtn).toHaveAttribute('aria-pressed', 'false')

    const footerThemeBtn = footer.getByRole('button', { name: '主题', exact: true })
    const initiallyDark = await page.evaluate(() => document.body.classList.contains('dark'))
    await footerThemeBtn.click()
    await rootPanel.getByRole('menuitem', { name: initiallyDark ? '切换到亮色模式' : '切换到暗色模式' }).click()
    await expect
      .poll(async() => await page.evaluate(() => document.body.classList.contains('dark')))
      .toBe(!initiallyDark)
    await footerThemeBtn.click()
    await rootPanel.getByRole('menuitem', { name: initiallyDark ? '切换到暗色模式' : '切换到亮色模式' }).click()
    await expect
      .poll(async() => await page.evaluate(() => document.body.classList.contains('dark')))
      .toBe(initiallyDark)

    // Default width must be the Standard preset (1160px + 100px padding = 1260px).
    await expect
      .poll(async() => {
        return await page.evaluate(() =>
          document.querySelector('#editor-width')?.textContent ?? ''
        )
      })
      .toContain('--editor-area-width: calc(100px + 1160px);')

    // 1) Top-left hamburger opens the Web application menu (not a native OS menu).
    const menuBtn = page.locator('.frameless-titlebar-menu')
    await expect(menuBtn).toBeVisible()
    await menuBtn.click()

    await expect(rootPanel).toBeVisible()
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'true')

    // Top-level Settings item exists without a submenu arrow, and File submenu no longer contains Preferences.
    const settingsItem = rootPanel.locator('.web-menu-item', { hasText: '设置' })
    await expect(settingsItem).toBeVisible()
    await expect(settingsItem.locator('.web-menu-arrow')).toHaveCount(0)

    const fileItem = rootPanel.locator('.web-menu-item', { hasText: '文件' })
    await fileItem.hover()
    const fileSubmenu = page.locator('.web-menu-panel[data-depth="1"]')
    await expect(fileSubmenu).toBeVisible()
    await expect(fileSubmenu).not.toContainText('偏好设置')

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

    // 3) Bottom-right word count popover shows summary rows and switches [标准, 宽, 全宽] live.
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
    const popFull = statsPopover.getByRole('radio', { name: '全宽' })
    await expect(popStandard).toHaveAttribute('aria-checked', 'true')

    await popWide.click()
    await expect(popWide).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: calc(100px + 1440px);')
    await expect
      .poll(async() =>
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--editor-area-width').trim()
        )
      )
      .toBe('calc(100px + 1440px)')

    await popFull.click()
    await expect(popFull).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: 100%;')
    await expect
      .poll(async() =>
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--editor-area-width').trim()
        )
      )
      .toBe('100%')
    await expect
      .poll(async() =>
        await page.evaluate(() => {
          const scroller = document.querySelector<HTMLElement>('.editor-component')
          const container = document.querySelector<HTMLElement>('.mu-container')
          if (!scroller || !container) return null
          return {
            widthDiff: Math.abs(container.getBoundingClientRect().width - scroller.clientWidth),
            overflowX: scroller.scrollWidth - scroller.clientWidth
          }
        })
      )
      .toMatchObject({ widthDiff: expect.any(Number), overflowX: expect.any(Number) })
    const fullWidthMetrics = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.editor-component')
      const container = document.querySelector<HTMLElement>('.mu-container')
      if (!scroller || !container) throw new Error('Expected .editor-component and .mu-container')
      return {
        widthDiff: Math.abs(container.getBoundingClientRect().width - scroller.clientWidth),
        overflowX: scroller.scrollWidth - scroller.clientWidth
      }
    })
    expect(fullWidthMetrics.widthDiff).toBeLessThanOrEqual(2)
    expect(fullWidthMetrics.overflowX).toBeLessThanOrEqual(1)

    // The active preset syncs between the editor and the Preferences window opened from the footer.
    await footerSettingsBtn.click()
    await expect(rootPanel).toHaveCount(0)
    const prefPage = await waitForNewPage(browser, (p) => p.url().includes('#/preference'), 15_000)
    const prefErrors = attachErrorCollector(prefPage)

    await prefPage.locator('.pref-sidebar .category .item', { hasText: '外观' }).click()
    const widthRow = prefPage.locator('#setting-editorLineWidth')
    await expect(widthRow).toBeVisible()
    await expect(widthRow.getByRole('radio', { name: '全宽' })).toHaveAttribute('aria-checked', 'true')

    await widthRow.getByRole('radio', { name: '标准' }).click()
    await expect(widthRow.getByRole('radio', { name: '标准' })).toHaveAttribute('aria-checked', 'true')
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#editor-width')?.textContent ?? ''))
      .toContain('--editor-area-width: calc(100px + 1160px);')

    await mtExecuteCommand(page, 'help.about')
    const aboutDialog = page.locator('.about-dialog .el-dialog')
    await expect(aboutDialog).toBeVisible()
    await expect(aboutDialog).toContainText(`v${desktopPackage.version}`)
    await page.keyboard.press('Escape')
    await expect(aboutDialog).toBeHidden()

    const editorErrs = getUnexpectedErrors(app.errors)
    const prefErrs = getUnexpectedErrors(prefErrors)
    expect(editorErrs.pageErrors).toEqual([])
    expect(editorErrs.consoleErrors).toEqual([])
    expect(prefErrs.pageErrors).toEqual([])
    expect(prefErrs.consoleErrors).toEqual([])
  })

  test('applies 3-tier content width, heading format toolbar positioning, and dark Mermaid contrast in dark mode', async() => {
    const pastelFills = [
      'rgb(255, 240, 230)',
      'rgb(230, 245, 255)',
      'rgb(235, 255, 240)',
      'rgb(255, 252, 230)',
      'rgb(255, 240, 245)'
    ]
    const markdown = [
      '# Intro',
      '',
      '```Lua',
      ...Array.from({ length: 30 }, (_, i) => `local item_${i} = ${i}`),
      '```',
      '',
      '### PathRequest路径请求处理流程',
      '',
      'Body paragraph text for spacing.',
      '',
      '```mermaid',
      'sequenceDiagram',
      '    participant A as Schedule',
      '    participant B as PositionFenceEvaluator',
      '    participant C as Redis',
      `    rect ${pastelFills[0]}`,
      '        A->>B: 位置上报 lat lon heading speed',
      '        Note right of B: 协议解析 WGS84',
      '    end',
      `    rect ${pastelFills[1]}`,
      '        B->>B: 步骤 1 前置过滤 7 项 AND 逻辑',
      '    end',
      `    rect ${pastelFills[2]}`,
      '        loop 每个 held path_id',
      '            B->>C: HGET c4c:path state',
      '            alt 有效持有',
      '                B-->>A: 进入围栏判定',
      '            end',
      '        end',
      '    end',
      `    rect ${pastelFills[3]}`,
      '        B->>B: 步骤 3 围栏判定',
      '    end',
      `    rect ${pastelFills[4]}`,
      '        A->>C: 记录释放日志',
      '    end',
      '```',
      ''
    ].join('\n')

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-dark-e2e-'))
    const docPath = path.join(tempDir, 'dark-check.md')
    fs.writeFileSync(docPath, markdown, 'utf8')

    app = await launchTauriApp({
      args: [docPath],
      preferences: { language: 'zh-CN', theme: 'dark', followSystemTheme: false, mermaidDarkTheme: 'dark' }
    })
    const { page } = app

    const editor = page.locator('.mu-editor')
    await expect(editor).toBeVisible()
    await expect(page.locator('body')).toHaveClass(/\bdark\b/)
    await expect
      .poll(async() => await page.evaluate(() => document.querySelector('#ag-theme')?.textContent ?? ''))
      .toMatch(/--editorAreaWidth:\s*1260px/)

    // Verify `#ag-theme` sits before `#editor-width` so dark theme defaults never override width presets.
    const styleOrder = await page.evaluate(() => {
      const ids = Array.from(document.head.querySelectorAll('style')).map((el) => el.id)
      return {
        themeIndex: ids.indexOf('ag-theme'),
        widthIndex: ids.indexOf('editor-width')
      }
    })
    expect(styleOrder.themeIndex).toBeGreaterThanOrEqual(0)
    expect(styleOrder.widthIndex).toBeGreaterThan(styleOrder.themeIndex)

    // Switch [宽, 全宽, 标准] and verify computed variable and `.mu-container` maxWidth.
    const statsTrigger = page.locator('.document-statistics-trigger')
    const statsPopover = page.locator('.document-statistics-popover')

    await statsTrigger.hover()
    await expect(statsPopover).toBeVisible()
    await statsPopover.getByRole('radio', { name: '宽', exact: true }).click()
    await expect
      .poll(async() =>
        await page.evaluate(() => {
          const container = document.querySelector('.mu-container')
          return {
            cssVar: getComputedStyle(document.documentElement).getPropertyValue('--editor-area-width').trim(),
            maxWidth: container ? getComputedStyle(container).maxWidth : ''
          }
        })
      )
      .toEqual({ cssVar: 'calc(100px + 1440px)', maxWidth: '1540px' })

    await statsPopover.getByRole('radio', { name: '全宽' }).click()
    await expect
      .poll(async() =>
        await page.evaluate(() => {
          const container = document.querySelector('.mu-container')
          return {
            cssVar: getComputedStyle(document.documentElement).getPropertyValue('--editor-area-width').trim(),
            maxWidth: container ? getComputedStyle(container).maxWidth : ''
          }
        })
      )
      .toEqual({ cssVar: '100%', maxWidth: '100%' })

    await statsPopover.getByRole('radio', { name: '标准' }).click()
    await expect
      .poll(async() =>
        await page.evaluate(() => {
          const container = document.querySelector('.mu-container')
          return container ? getComputedStyle(container).maxWidth : ''
        })
      )
      .toBe('1260px')

    await page.mouse.move(10, 10)
    await expect(statsPopover).toBeHidden()

    // Select `PathRequest` at the start of the h3 heading and confirm the toolbar stays above it.
    const heading = editor.locator('h3', { hasText: 'PathRequest路径请求处理流程' })
    await heading.scrollIntoViewIfNeeded()
    const targetGeometry = await heading.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let current = walker.nextNode()
      while (current) {
        const text = current.textContent ?? ''
        const idx = text.indexOf('PathRequest')
        if (idx >= 0) {
          const range = document.createRange()
          range.setStart(current, idx)
          range.setEnd(current, idx + 'PathRequest'.length)
          const r = range.getBoundingClientRect()
          const hr = el.getBoundingClientRect()
          return {
            startX: r.left + 2,
            endX: r.right - 2,
            y: r.top + r.height / 2,
            headingTop: hr.top
          }
        }
        current = walker.nextNode()
      }
      return null
    })
    expect(targetGeometry).not.toBeNull()
    if (!targetGeometry) throw new Error('Expected PathRequest heading geometry')

    await page.mouse.move(targetGeometry.startX, targetGeometry.y)
    await page.mouse.down()
    await page.mouse.move(targetGeometry.endX, targetGeometry.y, { steps: 6 })
    await page.mouse.up()
    await sleep(300)

    const toolbarMetrics = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.mu-float-wrapper.mu-format-picker-container')
      if (!el) return null
      const rect = el.getBoundingClientRect()
      return {
        opacity: getComputedStyle(el).opacity,
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom
      }
    })
    expect(toolbarMetrics).not.toBeNull()
    if (!toolbarMetrics) throw new Error('Expected inline format toolbar metrics')
    expect(toolbarMetrics.opacity).toBe('1')
    expect(toolbarMetrics.left).toBeGreaterThan(50)
    expect(toolbarMetrics.top).toBeGreaterThan(20)
    expect(toolbarMetrics.bottom).toBeLessThanOrEqual(targetGeometry.headingTop + 8)
    expect(targetGeometry.headingTop - toolbarMetrics.bottom).toBeLessThan(40)

    // Uppercase fence language (`Lua`) must highlight with Prism tokens just like `lua`.
    await expect
      .poll(async() => await editor.locator('pre.mu-code-block .mu-codeblock-content span.token').count())
      .toBeGreaterThan(0)

    // Small wheel scroll after scrolling down must keep the inline format toolbar visible.
    const scrollBeforeWheel = await page.evaluate(() => document.querySelector('.editor-component')?.scrollTop ?? 0)
    expect(scrollBeforeWheel).toBeGreaterThan(100)
    await page.mouse.wheel(0, 10)
    await sleep(250)
    const toolbarOpacityAfterSmallWheel = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.mu-float-wrapper.mu-format-picker-container')
      return el ? getComputedStyle(el).opacity : '0'
    })
    expect(toolbarOpacityAfterSmallWheel).toBe('1')

    // Dragging inside the active selection and cancelling (Escape) must restore the toolbar.
    const selectedMid = await page.evaluate(() => {
      const sel = document.getSelection()
      if (!sel || sel.rangeCount === 0) return null
      const r = sel.getRangeAt(0).getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    expect(selectedMid).not.toBeNull()
    if (!selectedMid) throw new Error('Expected active selection midpoint')
    await page.mouse.move(selectedMid.x, selectedMid.y)
    await page.mouse.down()
    await page.mouse.move(selectedMid.x + 20, selectedMid.y, { steps: 4 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await sleep(250)
    const toolbarOpacityAfterCancelDrag = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.mu-float-wrapper.mu-format-picker-container')
      return el ? getComputedStyle(el).opacity : '0'
    })
    expect(toolbarOpacityAfterCancelDrag).toBe('1')

    // Verify dark-mode Mermaid sequenceDiagram adapts pastel rect fills and boosts text/line contrast.
    const diagramPreview = editor.locator('.mu-diagram-preview')
    await diagramPreview.scrollIntoViewIfNeeded()
    await expect(diagramPreview.locator('svg rect.rect')).toHaveCount(5, { timeout: 20_000 })

    const mermaidMetrics = await diagramPreview.evaluate((previewEl) => {
      const svg = previewEl.querySelector('svg')
      if (!svg) throw new Error('Expected rendered Mermaid SVG inside diagram preview')
      const rects = Array.from(svg.querySelectorAll('rect.rect')).map((rect) => ({
        fill: rect.getAttribute('fill'),
        stroke: rect.getAttribute('stroke')
      }))
      const readFill = (selector: string): string | null => {
        const el = svg.querySelector(selector)
        return el ? getComputedStyle(el).fill : null
      }
      const readStroke = (selector: string): string | null => {
        const el = svg.querySelector(selector)
        return el ? getComputedStyle(el).stroke : null
      }
      return {
        rects,
        messageTextFill: readFill('.messageText'),
        loopTextFill: readFill('.loopText'),
        actorTextFill: readFill('text.actor'),
        noteTextFill: readFill('.noteText'),
        messageLineStroke: readStroke('.messageLine0')
      }
    })

    const rectFills = mermaidMetrics.rects.map((r) => r.fill)
    expect(new Set(rectFills).size).toBe(5)
    for (const fill of rectFills) {
      expect(pastelFills).not.toContain(fill)
    }
    for (const rect of mermaidMetrics.rects) {
      expect(rect.stroke).toBe('rgba(255, 255, 255, 0.14)')
    }
    expect(mermaidMetrics.messageTextFill).toBe('rgb(230, 237, 243)')
    expect(mermaidMetrics.loopTextFill).toBe('rgb(230, 237, 243)')
    expect(mermaidMetrics.actorTextFill).toBe('rgb(240, 246, 252)')
    expect(mermaidMetrics.noteTextFill).toBe('rgb(240, 246, 252)')
    expect(mermaidMetrics.messageLineStroke).toBe('rgb(203, 213, 225)')

    // 1) Left-clicking a rendered diagram opens MediaViewer without switching to source code.
    const diagramBlock = editor.locator('figure.mu-diagram-block')
    await expect(diagramBlock).not.toHaveClass(/\bmu-active\b/)
    await diagramPreview.click()
    const mediaViewer = page.locator('.image-viewer')
    await expect(mediaViewer).toBeVisible()
    await expect(mediaViewer.locator('.media-viewer-stage svg')).toHaveCount(1)
    await expect(diagramBlock).not.toHaveClass(/\bmu-active\b/)
    await page.keyboard.press('Escape')
    await expect(mediaViewer).toBeHidden()
    await expect(diagramBlock).not.toHaveClass(/\bmu-active\b/)

    // 2) Right-click menu -> 编辑图表 switches to diagram source code.
    await diagramPreview.click({ button: 'right' })
    const diagramMenu = page.locator('.web-menu-panel[data-depth="0"]')
    await expect(diagramMenu).toBeVisible()
    await expect(diagramMenu).toContainText('编辑图表')
    await expect(diagramMenu).toContainText('查看图表')
    await expect(diagramMenu).toContainText('删除图表')
    await diagramMenu.locator('.web-menu-item', { hasText: '编辑图表' }).click()
    await expect(diagramBlock).toHaveClass(/\bmu-active\b/)
    await expect(diagramBlock.locator('pre.mu-diagram-container')).toBeVisible()

    // 3) Exit edit mode, then hover toolbar Edit button switches to diagram source code.
    await heading.scrollIntoViewIfNeeded()
    await heading.click()
    await expect(diagramBlock).not.toHaveClass(/\bmu-active\b/)
    await diagramPreview.scrollIntoViewIfNeeded()
    const blockBox = await diagramBlock.boundingBox()
    expect(blockBox).not.toBeNull()
    if (!blockBox) throw new Error('Expected bounding box for diagram block')
    await page.mouse.move(blockBox.x + blockBox.width / 2, blockBox.y + blockBox.height / 2)
    await expect
      .poll(async() =>
        await page.evaluate(() => {
          const wrapper = document.querySelector<HTMLElement>('.mu-float-wrapper.mu-preview-tools-container')
          return wrapper ? getComputedStyle(wrapper).opacity : '0'
        })
      )
      .toBe('1')
    await page.locator('.mu-preview-tools li.item.edit').click()
    await expect(diagramBlock).toHaveClass(/\bmu-active\b/)
    await expect(diagramBlock.locator('pre.mu-diagram-container')).toBeVisible()

    // Trigger a dirty file-changed notification banner and verify the OK button stays single-line and reloads.
    await heading.scrollIntoViewIfNeeded()
    await heading.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' DIRTY_CHECK')
    await expect(page.locator('.title-bar .save-dot.show')).toHaveCount(1)
    fs.writeFileSync(
      docPath,
      '# Reloaded Disk Heading\n\nReloaded via confirm button.\n',
      'utf8'
    )
    const noticeBar = page.locator('.editor-notifications')
    await expect(noticeBar).toBeVisible({ timeout: 15_000 })
    await expect(noticeBar).toContainText('已在磁盘上发生变更')
    const confirmBtn = noticeBar.locator('.confirm-button')
    await expect(confirmBtn).toBeVisible()
    await expect(confirmBtn).toHaveText('确定')
    const confirmMetrics = await confirmBtn.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        width: rect.width,
        height: rect.height,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight
      }
    })
    expect(confirmMetrics.width).toBeGreaterThan(30)
    expect(confirmMetrics.height).toBeLessThanOrEqual(26)
    expect(confirmMetrics.scrollHeight).toBeLessThanOrEqual(confirmMetrics.clientHeight + 1)
    await confirmBtn.click()
    await expect(noticeBar).toHaveCount(0)
    await expect(editor).toContainText('Reloaded Disk Heading')

    const editorErrs = getUnexpectedErrors(app.errors)
    expect(editorErrs.pageErrors).toEqual([])
    expect(editorErrs.consoleErrors).toEqual([])
  })
})
