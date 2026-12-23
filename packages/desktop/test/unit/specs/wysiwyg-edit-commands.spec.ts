import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import assert from 'node:assert/strict'
import bus from '@/bus'
import { closeWebMenu, selectWebMenuItem, webMenuState } from '@/components/webMenu/menuStore'
import { installPlatformRuntime } from '@/platform/bootstrap'

const { executeCommand, getEditorContextMenuTemplate } = vi.hoisted(() => ({
  executeCommand: vi.fn().mockResolvedValue(undefined),
  getEditorContextMenuTemplate: vi.fn().mockResolvedValue([
    {
      id: 'cm.table',
      submenu: [{ id: 'cm.table.delete-row' }]
    },
    { id: 'cm.copy' }
  ])
}))

vi.mock('@/platform/ipc', () => ({
  executeCommand,
  getEditorContextMenuTemplate,
  invokeChannel: vi.fn().mockResolvedValue(undefined),
  onEvent: vi.fn(),
  onKeybindingsSaved: vi.fn(),
  sendChannel: vi.fn()
}))
vi.mock('@/platform/assets', () => ({ installAssetHook: vi.fn() }))
vi.mock('@/platform/fs', () => ({ fileUtils: {} }))
vi.mock('@/platform/window', () => ({ windowControl: {} }))
vi.mock('@/platform/runtime', () => ({
  platform: 'darwin',
  isTauriRuntime: () => true,
  bootInfo: { MARKDOWN_INCLUSIONS: [], keybindings: { 'edit.move-block-up': 'Alt+Up' } }
}))

beforeAll(() => installPlatformRuntime())
afterEach(() => {
  closeWebMenu()
  bus.all.clear()
  document.body.replaceChildren()
  vi.clearAllMocks()
})

const pressMoveUp = (element: Element): boolean => !element.dispatchEvent(
  new KeyboardEvent('keydown', {
    key: 'ArrowUp',
    code: 'ArrowUp',
    altKey: true,
    bubbles: true,
    cancelable: true
  })
)

it('dispatches the move shortcut only from an editable document', async() => {
  document.body.innerHTML = `
    <div id="wysiwyg" class="mu-editor" contenteditable="true"><p>Draft</p><input /></div>
    <div id="reading" class="mu-editor" contenteditable="false"></div>
    <div class="CodeMirror"><textarea></textarea></div>
    <input id="outline-search" />
  `
  const paragraph = document.querySelector('#wysiwyg p')
  assert(paragraph)
  await vi.waitFor(() => expect(pressMoveUp(paragraph)).toBe(true))
  expect(executeCommand).toHaveBeenCalledWith('edit.move-block-up')

  for (const selector of ['#wysiwyg input', '#reading', '.CodeMirror textarea', '#outline-search']) {
    const input = document.querySelector(selector)
    assert(input)
    expect(pressMoveUp(input)).toBe(false)
  }
  expect(executeCommand).toHaveBeenCalledOnce()
})

it('retains the right-clicked table cell through menu selection and drops detached targets', async() => {
  document.body.innerHTML = `
    <div class="mu-editor" contenteditable="true">
      <table><tbody>
        <tr><td class="mu-table-cell"><span>Heading</span></td></tr>
        <tr><td class="mu-table-cell"><span>Body</span></td></tr>
      </tbody></table>
      <p>Outside the table</p>
    </div>
  `
  const [header, body] = document.querySelectorAll('td')
  const openFor = async(cell: HTMLTableCellElement) => {
    const content = cell.firstElementChild
    assert(content)
    content.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(webMenuState.open).toBe(true))
    const action = webMenuState.items[0]?.submenu?.[0]
    assert(action)
    return action
  }
  const handleTableEdit = vi.fn()
  bus.on('table-context-edit', handleTableEdit)

  const bodyAction = await openFor(body)
  expect(getEditorContextMenuTemplate).toHaveBeenLastCalledWith(
    expect.objectContaining({ tableCellIsHeader: false })
  )
  const paragraph = document.querySelector('p')
  assert(paragraph)
  window.getSelection()?.selectAllChildren(paragraph)
  selectWebMenuItem(bodyAction)
  expect(handleTableEdit).toHaveBeenCalledWith({ action: 'delete-row', target: body })
  expect(executeCommand).not.toHaveBeenCalled()

  const headerAction = await openFor(header)
  expect(getEditorContextMenuTemplate).toHaveBeenLastCalledWith(
    expect.objectContaining({ tableCellIsHeader: true })
  )
  header.remove()
  selectWebMenuItem(headerAction)
  expect(handleTableEdit).toHaveBeenCalledOnce()
})
