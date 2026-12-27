import type { SaveDialogRequest } from '@shared/types/ipc'
import { invokeChannel } from './ipc'
import { getTestPlatform } from './runtime'

const getTestDialog = () => getTestPlatform()?.dialog

export const dialogAPI: DesktopDialogAPI = {
  showSave: (request: SaveDialogRequest) => {
    const mock = getTestDialog()?.showSave
    if (mock) return mock(request)
    return invokeChannel('mt::dialog::show-save', request)
  }
}
