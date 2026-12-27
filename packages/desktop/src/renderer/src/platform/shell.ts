import { invokeChannel, sendChannel } from './ipc'
import { getTestPlatform } from './runtime'

const getTestShell = () => getTestPlatform()?.shell

export const shellAPI: DesktopShellAPI = {
  openExternal: (url: string) => {
    const mock = getTestShell()?.openExternal
    if (mock) return mock(url)
    return invokeChannel('mt::shell::open-external', url)
  },
  showItemInFolder: (fullPath: string) => {
    const mock = getTestShell()?.showItemInFolder
    if (mock) {
      mock(fullPath)
      return
    }
    sendChannel('mt::shell::show-item', fullPath)
  },
  openPath: (fullPath: string) => {
    const mock = getTestShell()?.openPath
    if (mock) return mock(fullPath)
    return invokeChannel('mt::shell::open-path', fullPath)
  }
}
