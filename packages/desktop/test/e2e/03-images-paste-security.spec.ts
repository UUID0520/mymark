import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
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
  tauriInvokeRawRead,
  tauriInvokeRawWrite
} from './tauriHelpers'

interface LoadedImageInfo {
  alt: string
  src: string
  complete: boolean
  naturalWidth: number
  naturalHeight: number
}

test.describe('03 — Local images (mtasset), protocol security, binary IPC & clipboard paste', () => {
  let app: TauriAppHandle | null = null
  let tempDir = ''

  test.beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-tauri-img-'))
    const assetsDir = path.join(tempDir, 'assets')
    fs.mkdirSync(assetsDir, { recursive: true })

    const png = createValidPngBuffer(16, 16)
    fs.writeFileSync(path.join(assetsDir, 'pic #1 100%.png'), png)
    fs.writeFileSync(path.join(assetsDir, 'plain.png'), png)
    fs.writeFileSync(path.join(tempDir, '.env'), 'SECRET=123\n', 'utf8')

    const md = [
      '# Image and Security Test',
      '',
      '![Special Image](assets/pic%20%231%20100%25.png)',
      '',
      '![Plain Image](assets/plain.png)',
      '',
      'Paste target line.',
      ''
    ].join('\n')
    fs.writeFileSync(path.join(tempDir, 'img-test.md'), md, 'utf8')
  })

  test.afterEach(async() => {
    if (app) {
      if (process.platform === 'win32') await dismissWindowsDialogs(app.pid)
      await app.close()
      app = null
    }
    if (tempDir) {
      await removeDirWithRetry(tempDir)
      tempDir = ''
    }
  })

  test('uses typora-root-url for an article in a child directory without changing the image link', async() => {
    test.skip(process.platform !== 'win32', 'Exercises the desktop WebView2 project')
    const website = path.join(tempDir, 'site #1 100%')
    const posts = path.join(website, 'posts')
    const staticDir = path.join(website, 'static')
    fs.mkdirSync(posts, { recursive: true })
    fs.mkdirSync(staticDir, { recursive: true })
    const imagePath = path.join(staticDir, '产品 图#1%.png')
    fs.writeFileSync(imagePath, createValidPngBuffer(18, 12))
    const doc = path.join(posts, 'article.md')
    const markdown = '---\ntypora-root-url: ..\n---\n\n# Site article\n\n![Site logo](/static/产品%20图%231%25.png)\n'
    fs.writeFileSync(doc, markdown)

    app = await launchTauriApp({ args: [doc], preferences: { language: 'en' } })
    const { page } = app
    const logo = page.locator('.mu-editor img[alt="Site logo"]')
    await expect(logo).toHaveJSProperty('naturalWidth', 18)
    await expect(logo).toHaveJSProperty('naturalHeight', 12)
    const displayedPath = await logo.evaluate((img: HTMLImageElement) => new URL(img.src).searchParams.get('path'))
    expect(path.normalize(displayedPath ?? '')).toBe(imagePath)

    await mtExecuteCommand(page, 'file.save')
    await expect.poll(() => fs.readFileSync(doc, 'utf8')).toBe(markdown)

    await mtExecuteCommand(page, 'file.export-html')
    const exportButton = page.locator('.print-settings-dialog .button-primary')
    await expect(exportButton).toBeVisible()
    const confirm = confirmWindowsSaveDialog(app.pid, 20_000)
    await exportButton.click()
    await confirm

    const htmlPath = path.join(posts, 'article.html')
    await expect.poll(() => fs.existsSync(htmlPath), { timeout: 20_000 }).toBe(true)
    const html = fs.readFileSync(htmlPath, 'utf8')
    const exported = await page.evaluate((source) => new DOMParser().parseFromString(source, 'text/html')
      .querySelector('img[alt="Site logo"]')?.getAttribute('src'), html)
    expect(exported).toMatch(/^file:\/\//)
    expect(fileURLToPath(exported ?? '')).toBe(imagePath)
    expect(fs.readFileSync(doc, 'utf8')).toBe(markdown)
  })

  test('loads special-char images via mtasset, blocks .env with 403, verifies binary commands & paste', async() => {
    const imgTestPath = path.join(tempDir, 'img-test.md')
    const specialImgPath = path.join(tempDir, 'assets', 'pic #1 100%.png')
    const envPath = path.join(tempDir, '.env')
    const pngBuffer = createValidPngBuffer(16, 16)

    app = await launchTauriApp({
      args: [imgTestPath],
      preferences: { imagePreferRelativeDirectory: true }
    })
    const { page } = app

    const editor = page.locator('.mu-editor')
    await expect(editor).toBeVisible()
    await expect(editor).toContainText('Image and Security Test')

    // Verify both encoded special-char and plain relative PNG images load via mtasset.localhost.
    const imageSelector = '.mu-editor .mu-image-container img'
    await expect
      .poll(
        async() =>
          await page.evaluate((sel): LoadedImageInfo[] => {
            const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(sel))
            return imgs.map((img) => ({
              alt: img.alt,
              src: img.src,
              complete: img.complete,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight
            }))
          }, imageSelector),
        { timeout: 15_000 }
      )
      .toHaveLength(2)

    await expect
      .poll(
        async() =>
          await page.evaluate((sel): LoadedImageInfo[] => {
            const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(sel))
            return imgs.map((img) => ({
              alt: img.alt,
              src: img.src,
              complete: img.complete,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight
            }))
          }, imageSelector),
        { timeout: 15_000 }
      )
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            alt: 'Special Image',
            src: expect.stringMatching(/mtasset\.localhost/i),
            complete: true,
            naturalWidth: 16,
            naturalHeight: 16
          }),
          expect.objectContaining({
            alt: 'Plain Image',
            src: expect.stringMatching(/mtasset\.localhost/i),
            complete: true,
            naturalWidth: 16,
            naturalHeight: 16
          })
        ])
      )

    const loadedImages = await page.evaluate((sel): LoadedImageInfo[] =>
      Array.from(document.querySelectorAll<HTMLImageElement>(sel)).map((img) => ({
        alt: img.alt,
        src: img.src,
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      })),
    imageSelector
    )
    expect(loadedImages.length).toBe(2)
    for (const img of loadedImages) {
      expect(img.src).toMatch(/mtasset\.localhost/i)
      expect(img.complete).toBe(true)
      expect(img.naturalWidth).toBe(16)
      expect(img.naturalHeight).toBe(16)
    }

    // Security: mtasset:// must forbid non-media files such as .env (HTTP 403).
    const securityCheck = await page.evaluate(
      async({ secretPath, validPngPath }) => {
        const blockedRes = await fetch(
          `http://mtasset.localhost/file?path=${encodeURIComponent(secretPath)}`
        )
        const blockedBody = await blockedRes.text()
        const allowedRes = await fetch(
          `http://mtasset.localhost/file?path=${encodeURIComponent(validPngPath)}`
        )
        return {
          blockedStatus: blockedRes.status,
          blockedBody,
          allowedStatus: allowedRes.status,
          allowedContentType: allowedRes.headers.get('content-type') ?? ''
        }
      },
      { secretPath: envPath, validPngPath: specialImgPath }
    )
    expect(securityCheck.blockedStatus).toBe(403)
    expect(securityCheck.blockedBody).not.toContain('SECRET=123')
    expect(securityCheck.allowedStatus).toBe(200)
    expect(securityCheck.allowedContentType).toContain('image/png')

    // Native binary Tauri commands: mt_write_file_bytes + mt_read_file_bytes + mt_read_image_source.
    const writtenPath = path.join(tempDir, 'bin-out', 'written.png')
    await tauriInvokeRawWrite<void>(page, 'mt_write_file_bytes', pngBuffer, {
      'x-mt-path': encodeURIComponent(writtenPath),
      'x-mt-ensure-dir': '1'
    })
    const diskBytes = fs.readFileSync(writtenPath)
    expect(Buffer.compare(diskBytes, pngBuffer)).toBe(0)

    const readBack = await tauriInvokeRawRead(page, 'mt_read_file_bytes', { path: writtenPath })
    expect(Buffer.compare(Buffer.from(readBack), pngBuffer)).toBe(0)

    const packedImage = await tauriInvokeRawRead(page, 'mt_read_image_source', {
      src: pathToFileURL(specialImgPath).href
    })
    const nullSep = packedImage.indexOf(0)
    expect(nullSep).toBeGreaterThan(0)
    const decodedMime = Buffer.from(packedImage.subarray(0, nullSep)).toString('utf8')
    const decodedImageBytes = Buffer.from(packedImage.subarray(nullSep + 1))
    expect(decodedMime.length).toBeGreaterThan(0)
    expect(Buffer.compare(decodedImageBytes, pngBuffer)).toBe(0)

    // Clipboard binary image write using a valid ticket from begin-image-copy, followed by Edit->Paste.
    const ticket = await mtInvoke<number | null>(page, 'mt::clipboard::begin-image-copy', [])
    expect(typeof ticket).toBe('number')
    expect(ticket).toBeGreaterThan(0)

    const wroteImg = await tauriInvokeRawWrite<boolean>(page, 'mt_clipboard_write_image', pngBuffer, {
      'x-mt-options': encodeURIComponent(JSON.stringify({ ticket }))
    })
    expect(wroteImg).toBe(true)

    const pasteParagraph = editor.locator('p, .mu-paragraph', { hasText: 'Paste target line.' }).first()
    await pasteParagraph.click()
    await page.keyboard.press('End')
    await mtExecuteCommand(page, 'edit.paste')
    await expect
      .poll(
        async() =>
          await page.evaluate(
            () => document.querySelectorAll('.mu-editor .mu-image-container img').length
          ),
        { timeout: 10_000 }
      )
      .toBeGreaterThanOrEqual(3)

    // Verify Edit->Paste with text clipboard inserts cleanly into Muya.
    const textMarker = 'PASTE_TEXT_VERIFIED_42'
    const wroteText = await mtInvoke<boolean>(page, 'mt::clipboard::write-text', [textMarker])
    expect(wroteText).toBe(true)

    await pasteParagraph.click()
    await page.keyboard.press('End')
    await mtExecuteCommand(page, 'edit.paste')
    await expect(editor).toContainText(textMarker, { timeout: 10_000 })

    // Allow only Chromium's expected network log from our intentional 403 security fetch.
    const { consoleErrors, pageErrors } = getUnexpectedErrors(app.errors, [
      /status of 403/i,
      /mtasset\.localhost.*403/i
    ])
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('copies an image to the document folder and preserves the global folder for other tabs', async() => {
    test.skip(process.platform !== 'win32', 'Exercises the desktop WebView2 project')
    const input = path.join(tempDir, 'assets', 'plain.png')
    const notesDir = path.join(tempDir, 'notes')
    fs.mkdirSync(notesDir)
    const cases = [
      {
        title: 'Tutorial',
        doc: path.join(tempDir, 'tutorial.md'),
        folder: 'tutorial.assets',
        markdown: '---\ntypora-copy-images-to: tutorial.assets\n---\n\n# Tutorial\n\n![]()\n'
      },
      {
        title: 'Notes',
        doc: path.join(notesDir, 'notes.md'),
        folder: 'assets',
        markdown: '# Notes\n\n![]()\n'
      }
    ]
    for (const { doc, markdown } of cases) fs.writeFileSync(doc, markdown)

    app = await launchTauriApp({
      args: [cases[0].doc],
      preferences: {
        language: 'en',
        imageInsertAction: 'folder',
        imagePreferRelativeDirectory: true
      }
    })
    const { page } = app
    const editor = page.locator('.mu-editor')
    const tool = page.locator('.mu-image-selector')
    for (const entry of cases) {
      if (entry !== cases[0]) await mtSend(page, 'mt::open-file', [entry.doc, {}])
      await expect(editor.getByText(entry.title, { exact: true })).toBeVisible()

      await editor.locator('.mu-empty-image').click()
      await tool.locator('input.src').fill(input)
      await tool.getByRole('button', { name: 'Embed Image' }).click()
      await expect(editor.locator('.mu-image-container img')).toHaveJSProperty('naturalWidth', 16)

      const destination = path.join(path.dirname(entry.doc), entry.folder)
      // The atomic hash copy writes a `.tmp*` file before persisting the final name.
      const listFinalFiles = (): string[] =>
        fs.readdirSync(destination).filter((name) => !name.startsWith('.'))
      await expect.poll(listFinalFiles).toHaveLength(1)
      const names = listFinalFiles()
      expect(fs.readFileSync(path.join(destination, names[0]))).toEqual(fs.readFileSync(input))
      await mtExecuteCommand(page, 'file.save')
      await expect.poll(() => fs.readFileSync(entry.doc, 'utf8').replace(/\\+/g, '/'))
        .toContain('![](' + entry.folder + '/' + names[0] + ')')
    }
  })
})
