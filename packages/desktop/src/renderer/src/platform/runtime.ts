import type { BootInfo } from '@shared/types/ipc'

export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const getTestPlatform = (): TestPlatform | undefined =>
  !isTauriRuntime() && typeof window !== 'undefined' ? window.__MT_TEST_PLATFORM__ : undefined

const inferPlatform = (): NodeJS.Platform => {
  const testPlatform = getTestPlatform()?.platform
  if (testPlatform) return testPlatform
  if (typeof process !== 'undefined' && typeof process?.platform === 'string') {
    return process.platform
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : ''
  if (ua.includes('win')) return 'win32'
  if (ua.includes('mac')) return 'darwin'
  return 'linux'
}

const rawBoot =
  typeof window !== 'undefined' ? window.__MARKTEXT_TAURI_BOOT__ : undefined

const resolvedPlatform: NodeJS.Platform = rawBoot?.platform ?? inferPlatform()

const mergedEnv: Record<string, string> = {
  NODE_ENV: import.meta.env?.DEV ? 'development' : 'production',
  MARKTEXT_VERSION: typeof MARKTEXT_VERSION !== 'undefined' ? MARKTEXT_VERSION : '',
  MARKTEXT_VERSION_STRING:
    typeof MARKTEXT_VERSION_STRING !== 'undefined' ? MARKTEXT_VERSION_STRING : '',
  ...(rawBoot?.env ?? {})
}

export const bootInfo: BootInfo = {
  platform: resolvedPlatform,
  arch: rawBoot?.arch ?? 'x64',
  versions: rawBoot?.versions ?? { tauri: '2' },
  env: mergedEnv,
  paths: {
    resources: rawBoot?.paths?.resources ?? '',
    userData: rawBoot?.paths?.userData ?? '',
    cwd: rawBoot?.paths?.cwd ?? ''
  },
  MARKDOWN_INCLUSIONS: rawBoot?.MARKDOWN_INCLUSIONS ?? [],
  urlQuery: rawBoot?.urlQuery,
  windowType: rawBoot?.windowType,
  language: rawBoot?.language,
  translations: rawBoot?.translations,
  preferences: rawBoot?.preferences,
  userData: rawBoot?.userData,
  keybindings: rawBoot?.keybindings,
  keyboardInfo: rawBoot?.keyboardInfo,
  isMaximized: rawBoot?.isMaximized,
  isFullScreen: rawBoot?.isFullScreen
}

export const platform: NodeJS.Platform = bootInfo.platform
export const isOsx: boolean = platform === 'darwin'
export const isWindows: boolean = platform === 'win32'
export const isLinux: boolean = platform === 'linux'
export const paths: BootInfo['paths'] = bootInfo.paths
export const env: BootInfo['env'] = bootInfo.env

export const getRuntimePlatform = (): NodeJS.Platform => getTestPlatform()?.platform ?? platform

export const hasIpcBridge = (): boolean => isTauriRuntime() || Boolean(getTestPlatform()?.onEvent)
