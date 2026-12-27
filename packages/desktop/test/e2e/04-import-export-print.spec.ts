import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  type TauriAppHandle,
  confirmWindowsSaveDialog,
  createValidPngBuffer,
  dismissWindowsDialogs,
  getUnexpectedErrors,
  launchTauriApp,
  mtExecuteCommand,
  mtInvoke,
  mtSend,
  removeDirWithRetry,
  sleep
} from './tauriHelpers'

const pollFileBytes = async(filePath: string, minBytes: number, timeoutMs = 20_000): Promise<Buffer> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const exists = fs.existsSync(filePath)
    if (exists) {
      const data = fs.readFileSync(filePath)
      if (data.length >= minBytes) return data
    }
    await sleep(150)
  }
  throw new Error(`Expected file >= ${minBytes} bytes at ${filePath} within ${timeoutMs}ms`)
}

test.describe('04 — HTML export, native WebView2 PDF export, Pandoc import & print DOM preservation', () => {
  let app: TauriAppHandle | null = null
  let tempDir = ''

  test.beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-tauri-exp-'))
    const assetsDir = path.join(tempDir, 'assets')
    fs.mkdirSync(assetsDir, { recursive: true })
    fs.writeFileSync(path.join(assetsDir, 'diagram.png'), createValidPngBuffer(16, 16))

    const richMarkdown = [
      '# Export Verification Heading',
      '',
      'Rich document body with **bold** and *italic* formatting.',
      '',
      '## Export Verification Section',
      '',
      '| Item | Value |',
      '| :--- | ---: |',
      '| Alpha | 100 |',
      '| Beta | 200 |',
      '',
      '```ts',
      'const exported = true',
      '```',
      '',
      '![Local Diagram](assets/diagram.png)',
      ''
    ].join('\n')

    // Naming the source file `exported.md` makes `handle_export` prefill
    // `<tempDir>/exported.html` and `<tempDir>/exported.pdf` in the Save dialog.
    fs.writeFileSync(path.join(tempDir, 'exported.md'), richMarkdown, 'utf8')
  })

  test.afterEach(async() => {
    if (app) {
      await dismissWindowsDialogs(app.pid)
      await app.close()
      app = null
    }
    if (tempDir) {
      await removeDirWithRetry(tempDir)
      tempDir = ''
    }
  })

  test('exports styled HTML and PDF outlines, imports via Pandoc if installed, and preserves print DOM', async() => {
    const docPath = path.join(tempDir, 'exported.md')
    const htmlOutPath = path.join(tempDir, 'exported.html')
    const pdfOutPath = path.join(tempDir, 'exported.pdf')
    const pngOutPath = path.join(tempDir, 'exported.png')

    app = await launchTauriApp({
      args: [docPath],
      preferences: { theme: 'light', followSystemTheme: false }
    })
    const { page } = app

    const editor = page.locator('.mu-editor')
    await expect(editor).toBeVisible()
    await expect(editor.locator('h1')).toContainText('Export Verification Heading')
    await expect
      .poll(
        async() =>
          await page.evaluate(() => {
            const img = document.querySelector<HTMLImageElement>('.mu-editor .mu-image-container img')
            return Boolean(img && img.complete && img.naturalWidth === 16)
          }),
        { timeout: 15_000 }
      )
      .toBe(true)

    // 1. HTML Export through the real Export Settings dialog + native Save dialog.
    await mtExecuteCommand(page, 'file.export-html')
    const exportConfirmBtn = page.locator('.print-settings-dialog .button-primary')
    await expect(exportConfirmBtn).toBeVisible()

    const htmlDialogConfirm = confirmWindowsSaveDialog(app.pid, 20_000)
    await exportConfirmBtn.click()
    await htmlDialogConfirm

    const htmlBytes = await pollFileBytes(htmlOutPath, 1024, 20_000)
    const htmlText = htmlBytes.toString('utf8')
    expect(htmlBytes.length).toBeGreaterThan(1024)
    expect(htmlText).toContain('<html')
    expect(htmlText).toContain('Export Verification Heading')
    expect(htmlText).toContain('<table')

    // An A4 export exercises pagination with the user's top margin.
    await mtExecuteCommand(page, 'file.export-file.pdf')
    await expect(exportConfirmBtn).toBeVisible()
    await expect(page.locator('.print-settings-dialog .page-size-select')).toContainText('A4')

    const exportDialog = page.locator('.print-settings-dialog')
    const pageTab = exportDialog.locator('[role="tab"][aria-controls="pane-page"]')
    const styleTab = exportDialog.locator('[role="tab"][aria-controls="pane-style"]')
    const accent = await exportConfirmBtn.evaluate((button) => getComputedStyle(button).backgroundColor)
    await expect(exportDialog.locator('.el-tabs__active-bar')).toHaveCSS('background-color', accent)
    await expect(pageTab).toHaveCSS('color', accent)
    await styleTab.hover()
    await expect(styleTab).toHaveCSS('color', accent)
    await styleTab.click()
    await expect(styleTab).toHaveAttribute('aria-selected', 'true')
    await expect(styleTab).toHaveCSS('color', accent)
    await pageTab.click()

    const topMargin = exportDialog.locator('.el-input-number').first()
    const topMarginInput = topMargin.locator('input')
    await expect(topMargin.locator('.el-input__wrapper')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(topMarginInput).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(topMargin.locator('.el-input-number__increase')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await topMarginInput.fill('25')
    await topMarginInput.press('Tab')

    const pdfDialogConfirm = confirmWindowsSaveDialog(app.pid, 20_000)
    await exportConfirmBtn.click()
    await pdfDialogConfirm

    const pdfBytes = await pollFileBytes(pdfOutPath, 1024, 25_000)
    expect(pdfBytes.length).toBeGreaterThan(1024)
    expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(pdfBytes.includes(Buffer.from('/Outlines'))).toBe(true)
    await expect(page.locator('article.print-container')).toHaveCount(0)

    // 2b. PNG Image Export via WebView2 CDP Page.captureScreenshot (default 1000px * 2x).
    await mtExecuteCommand(page, 'file.export-image')
    await expect(exportConfirmBtn).toBeVisible()
    await expect(page.locator('.print-settings-dialog .image-format-select')).toBeVisible()
    await expect(exportDialog.locator('.image-quality')).toHaveCount(0)

    const pngDialogConfirm = confirmWindowsSaveDialog(app.pid, 20_000)
    await exportConfirmBtn.click()
    await pngDialogConfirm

    const pngBytes = await pollFileBytes(pngOutPath, 2048, 25_000)
    expect(pngBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)
    const pngWidth = pngBytes.readUInt32BE(16)
    const pngHeight = pngBytes.readUInt32BE(20)
    expect(pngWidth).toBe(2000)
    expect(pngHeight).toBeGreaterThan(200)
    await expect(page.locator('article.print-container')).toHaveCount(0)
    await expect(page.locator('body.image-export-active')).toHaveCount(0)

    await mtExecuteCommand(page, 'file.export-image')
    await exportDialog.locator('.image-format-select .el-select').click()
    await page.getByRole('option', { name: /JPEG/ }).click()
    const jpegQuality = exportDialog.locator('.image-quality').getByRole('slider')
    await expect(jpegQuality).toHaveAttribute('aria-valuenow', '92')
    await jpegQuality.press('ArrowRight')
    await expect(jpegQuality).toHaveAttribute('aria-valuenow', '93')
    await page.keyboard.press('Escape')
    await expect(exportConfirmBtn).toBeHidden()

    // 3. Pandoc Import (when pandoc is installed on the host).
    const cmdExists = await mtInvoke<boolean>(page, 'mt::cmd::exists', ['pandoc'])
    const pandocInfo = await mtInvoke<{ command?: string | null }>(page, 'mt::pandoc::command', [])
    const hasPandoc = cmdExists || Boolean(pandocInfo?.command)

    if (hasPandoc) {
      const sampleHtmlPath = path.join(tempDir, 'sample.html')
      fs.writeFileSync(
        sampleHtmlPath,
        '<!DOCTYPE html><html><body><h1>Imported Heading</h1><p>Imported body from Pandoc.</p></body></html>',
        'utf8'
      )

      await mtSend(page, 'mt::window::drop', [[sampleHtmlPath]])
      await expect(editor).toContainText('Imported Heading', { timeout: 15_000 })
      await expect(editor).toContainText('Imported body from Pandoc.')

      const hasStrayFrontmatter = await page.evaluate(() => {
        const fmBlock = document.querySelector('.mu-editor .mu-frontmatter')
        const rawText = (document.querySelector('.mu-editor')?.textContent ?? '').trimStart()
        return Boolean(fmBlock) || rawText.startsWith('---')
      })
      expect(hasStrayFrontmatter).toBe(false)

      // Switch back to exported.md so Print DOM preservation checks the local image too.
      await mtExecuteCommand(page, 'tabs.switchToFirst')
      await expect(editor).toContainText('Export Verification Heading')
    } else {
      test.info().annotations.push({
        type: 'note',
        description: 'pandoc not installed on host; skipped Pandoc import check'
      })
    }

    // 4. Print DOM Preservation: article.print-container must remain intact with rewritten
    // mtasset:// images when ShowPrintUI opens, and clean up only on afterprint.
    await page.evaluate(() => {
      const w = window as unknown as {
        __mtPrintProbe?: {
          attached: boolean
          imgSrc: string
          text: string
          afterprintFired: boolean
          removedBeforeAfterprint: boolean
        }
      }
      w.__mtPrintProbe = {
        attached: false,
        imgSrc: '',
        text: '',
        afterprintFired: false,
        removedBeforeAfterprint: false
      }
      const onAfterPrint = () => {
        if (w.__mtPrintProbe) {
          w.__mtPrintProbe.afterprintFired = true
        }
      }
      window.addEventListener('afterprint', onAfterPrint, { capture: true, once: true })
      const observer = new MutationObserver(() => {
        const probe = w.__mtPrintProbe
        if (!probe) return
        const article = document.querySelector('article.print-container')
        if (article && !probe.attached) {
          const img = article.querySelector<HTMLImageElement>('img')
          probe.attached = true
          probe.imgSrc = img?.getAttribute('src') ?? ''
          probe.text = article.textContent ?? ''
        } else if (!article && probe.attached && !probe.afterprintFired) {
          probe.removedBeforeAfterprint = true
        }
        if (!article && probe.afterprintFired) {
          observer.disconnect()
        }
      })
      observer.observe(document.body, { childList: true })
    })

    await mtExecuteCommand(page, 'file.print')
    await expect(exportConfirmBtn).toBeVisible()
    // Dismiss the native WebView2 modal Print dialog once it opens so JS execution resumes.
    const closePrintDialog = (async() => {
      await sleep(1200)
      await dismissWindowsDialogs(app?.pid ?? 0, 5_000)
    })()
    await exportConfirmBtn.click()
    await closePrintDialog

    const printDomState = await page.evaluate(() => {
      const w = window as unknown as {
        __mtPrintProbe?: {
          attached: boolean
          imgSrc: string
          text: string
          afterprintFired: boolean
          removedBeforeAfterprint: boolean
        }
      }
      return w.__mtPrintProbe ?? null
    })
    expect(printDomState).not.toBeNull()
    expect(printDomState?.attached).toBe(true)
    expect(printDomState?.removedBeforeAfterprint).toBe(false)
    expect(printDomState?.text).toContain('Export Verification Heading')
    expect(printDomState?.imgSrc).toMatch(/mtasset\.localhost/i)

    await page.evaluate(() => {
      window.dispatchEvent(new Event('afterprint'))
    })
    await expect(page.locator('article.print-container')).toHaveCount(0)

    const { consoleErrors, pageErrors } = getUnexpectedErrors(app.errors)
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })
})
