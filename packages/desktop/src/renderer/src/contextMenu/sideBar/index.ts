import type { ProjectRoot } from '@shared/types/project'
import { executeCommand } from '@/platform'
import {
  SEPARATOR,
  getNewFile,
  getNewDirectory,
  getCOPY,
  getCUT,
  getPASTE,
  getRENAME,
  getDELETE,
  getCopyPath,
  getShowInFolder
} from './menuItems'
import { t } from '../../i18n'
import { popupContextMenu, type ContextMenuItem } from '../popupMenu'

const undoFileOperation = (): ContextMenuItem => ({
  label: t('menu.file.undoFileOperation'),
  click: () => { void executeCommand('file.undo-file-operation') }
})

export const showContextMenu = (
  event: { clientX: number; clientY: number },
  hasPathCache: boolean
): void => {
  const contextItems: ContextMenuItem[] = [
    getNewFile(),
    getNewDirectory(),
    SEPARATOR,
    getCOPY(),
    getCUT(),
    getPASTE(),
    SEPARATOR,
    getRENAME(),
    getDELETE(),
    undoFileOperation(),
    SEPARATOR,
    getCopyPath(),
    getShowInFolder()
  ]

  contextItems[5].enabled = hasPathCache

  const items: ContextMenuItem[] = contextItems.map((item) => {
    if (!item || item.type === 'separator') return item
    const click = item.click
    return {
      ...item,
      click: click ? () => click(null, null) : undefined
    }
  })

  popupContextMenu(items, { x: event.clientX, y: event.clientY })
}

export const showRootContextMenu = (
  event: { clientX: number; clientY: number },
  hasClipboard: boolean,
  status: ProjectRoot['status'],
  remove: () => void,
  reload: () => void
): void => {
  const items: ContextMenuItem[] = []
  if (status === 'ready') {
    items.push(
      getNewFile(),
      getNewDirectory(),
      { ...getPASTE(), enabled: hasClipboard },
      SEPARATOR,
      { label: t('sideBar.tree.refreshFolder'), click: reload },
      undoFileOperation(),
      SEPARATOR
    )
  } else if (status === 'unavailable') {
    items.push({ label: t('sideBar.tree.retryFolder'), click: reload }, SEPARATOR)
  }
  items.push(getCopyPath(), getShowInFolder(), SEPARATOR, { label: t('sideBar.tree.removeFolder'), click: remove })
  popupContextMenu(items.map(item => {
    if (!item || item.type === 'separator') return item
    const click = item.click
    return { ...item, click: click ? () => click(null, null) : undefined }
  }), { x: event.clientX, y: event.clientY })
}
