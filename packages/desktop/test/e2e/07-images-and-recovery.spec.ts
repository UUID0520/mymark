import { expect, test } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  type TauriAppHandle,
  confirmWindowsSaveDialog,
  createValidPngBuffer,
  launchTauriApp,
  mtExecuteCommand,
  mtInvoke,
  removeDirWithRetry,
  runPowerShellEncoded
} from './tauriHelpers'

async function chooseImageAction(
  pid: number,
  name: 'Move image folder' | 'Keep images in place' | 'Cancel'
) {
  await runPowerShellEncoded(
    `
    $ProgressPreference = 'SilentlyContinue'
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -Namespace MyMark -Name Dialog -MemberDefinition @"
    public delegate bool Visitor(System.IntPtr hwnd, System.IntPtr data);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    public static extern bool EnumThreadWindows(int threadId, Visitor visitor, System.IntPtr param);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    public static extern int GetClassName(System.IntPtr hwnd, System.Text.StringBuilder name, int maxCount);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    public static extern bool PostMessage(System.IntPtr hwnd, int message, System.IntPtr wParam, System.IntPtr lParam);
"@
    $deadline = [DateTime]::UtcNow.AddSeconds(13)
    $visit = [MyMark.Dialog+Visitor]{
      param($handle, $data)
      $class = New-Object System.Text.StringBuilder 120
      [void][MyMark.Dialog]::GetClassName($handle, $class, 120)
      if ($class.ToString() -eq '#32770') {
        $script:dialog = $handle
      }
      return $true
    }
    while ([DateTime]::UtcNow -lt $deadline) {
      $script:dialog = [IntPtr]::Zero
      foreach ($thread in (Get-Process -Id ${pid}).Threads) {
        [void][MyMark.Dialog]::EnumThreadWindows($thread.Id, $visit, [IntPtr]::Zero)
      }
      if ($script:dialog -ne [IntPtr]::Zero) {
        $dlg = [System.Windows.Automation.AutomationElement]::FromHandle($script:dialog)
        $label = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, '${name}')
        $control = $dlg.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $label)
        if ($null -ne $control) {
          $id = [int]($control.Current.AutomationId -replace '^CommandButton_', '')
          if ($id -gt 0) {
            [void][MyMark.Dialog]::PostMessage($script:dialog, 0x0466, [IntPtr]$id, [IntPtr]::Zero)
            exit 0
          }
        }
        $names = $dlg.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }
      }
      Start-Sleep -Milliseconds 150
    }
    throw "Image action '${name}' not available. Dialog $script:dialog. Controls $names, ID $id"
  `,
    18000
  )
}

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
      chooseImageAction(pid, 'Cancel')
    ])
    expect(cancelled).toBe(false)
    expect(fs.existsSync(dest)).toBe(false)
    expect(fs.existsSync(path.join(dir, 'report.assets', 'fig.png'))).toBe(true)
    await Promise.all([
      mtInvoke(page, 'mt::fs::move', [src, dest]),
      chooseImageAction(pid, 'Move image folder')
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
    await Promise.all([file.dragTo(folder), chooseImageAction(pid, 'Keep images in place')])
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
