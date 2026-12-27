// Renderer build-time globals and platform API interfaces.

import type { BootInfo, PlantumlFetchResult, SaveDialogRequest, ClipboardImageWriteOptions } from '@shared/types/ipc'
import type { MenuTemplate, MenuPopupPosition } from '@shared/types/menu'
import type { SerializedStat } from '@shared/types/files'
import type { UploadRequest } from '@shared/types/images'

declare global {
  const MARKTEXT_VERSION: string
  const MARKTEXT_VERSION_STRING: string

  type EventSubscription = (() => void) & { ready: Promise<void> }

  interface DesktopShellAPI {
    openExternal(url: string): Promise<void>
    showItemInFolder(fullPath: string): void
    openPath(fullPath: string): Promise<string>
  }

  interface DesktopClipboardAPI {
    writeText(text: string): Promise<boolean>
    readText(): Promise<string>
    readHtml?: () => Promise<string>
    readImage?: () => Promise<Uint8Array | null>
    guessFilePath(): Promise<string | null>
    writeImage(png: Uint8Array, options?: ClipboardImageWriteOptions): Promise<boolean>
    beginImageCopy(marker?: string): Promise<number | null>
    cancelImageCopy(ticket: number): Promise<void>
    readImageSource(src: string): Promise<PlantumlFetchResult>
  }

  interface DesktopDialogAPI {
    showSave(request: SaveDialogRequest): Promise<string | null>
  }

  interface DesktopWebFrameAPI {
    setZoomFactor(factor: number): void
    setZoomLevel(level: number): void
  }

  interface DesktopWindowControlAPI {
    minimize(): void
    maximize(): void
    unmaximize(): void
    toggleMaximize(): void
    close(): void
    setFullScreen(flag: boolean): void
    toggleFullScreen(): void
    isMaximized(): Promise<boolean>
    isFullScreen(): Promise<boolean>
    startDragging(): void
    popupMenu(template: MenuTemplate, position?: MenuPopupPosition, popupId?: string): void
    popupApplicationMenu(position?: MenuPopupPosition): void
  }

  interface DiagramAPI {
    fetchPlantuml(
      server: string,
      encoded: string,
      format: 'svg' | 'png'
    ): Promise<PlantumlFetchResult>
  }

  interface FileUtilsAPI {
    isFile(p: string): Promise<boolean>
    isDirectory(p: string): Promise<boolean>
    emptyDir(p: string): Promise<void>
    copy(src: string, dest: string): Promise<void>
    copyWithContentHash(src: string, outputDir: string): Promise<string>
    ensureDir(p: string): Promise<void>
    outputFile(p: string, data: string | Uint8Array): Promise<void>
    move(src: string, dest: string): Promise<boolean | void>
    stat(p: string): Promise<SerializedStat>
    writeFile(p: string, data: string | Uint8Array): Promise<void>
    readFile(p: string, encoding?: string): Promise<string | Uint8Array>
    pathExists(p: string): Promise<boolean>
    unlink(p: string): Promise<void>
    readdir(p: string): Promise<string[]>
    isExecutable(p: string): Promise<boolean>
    isChildOfDirectory(dir: string, child: string): boolean
    hasMarkdownExtension(filename: string): boolean
    isSamePathSync(a: string, b: string, isNormalized?: boolean): boolean
    isImageFile(p: string): Promise<boolean>
    MARKDOWN_INCLUSIONS: string[]
  }

  interface PathAPI {
    basename(path: string, ext?: string): string
    dirname(path: string): string
    extname(path: string): string
    join(...paths: string[]): string
    resolve(...paths: string[]): string
    relative(from: string, to: string): string
    isAbsolute(path: string): boolean
    normalize(path: string): string
    parse(path: string): { root: string; dir: string; base: string; ext: string; name: string }
    format(pathObject: {
      root?: string
      dir?: string
      base?: string
      ext?: string
      name?: string
    }): string
    sep: string
    delimiter: string
  }

  interface CommandExistsAPI {
    exists(name: string): Promise<boolean>
  }

  interface I18nUtilsAPI {
    loadTranslations(language: string): Promise<Record<string, unknown>>
  }

  interface RipgrepAPI {
    start(req: unknown): Promise<{ searchId: string }>
    cancel(searchId: string): void
    onMatch(handler: (payload: unknown) => void): EventSubscription
    onProgress(handler: (payload: unknown) => void): EventSubscription
    onDone(handler: (payload: unknown) => void): EventSubscription
    onError(handler: (payload: unknown) => void): EventSubscription
    onCancelled(handler: (payload: unknown) => void): EventSubscription
  }

  interface UploaderAPI {
    uploadImage(req: UploadRequest): Promise<string>
  }

  interface FontsAPI {
    list(): Promise<string[]>
  }

  interface TestPlatform {
    platform?: NodeJS.Platform
    path?: Partial<PathAPI>
    fileUtils?: Partial<FileUtilsAPI>
    clipboard?: Partial<DesktopClipboardAPI>
    dialog?: Partial<DesktopDialogAPI>
    shell?: Partial<DesktopShellAPI>
    webFrame?: Partial<DesktopWebFrameAPI>
    windowControl?: Partial<DesktopWindowControlAPI>
    commandExists?: CommandExistsAPI
    diagramAPI?: DiagramAPI
    fontsAPI?: FontsAPI
    i18nAPI?: I18nUtilsAPI
    uploaderAPI?: UploaderAPI
    ripgrep?: Partial<RipgrepAPI>
    fetchLinkHtml?: (url: string) => Promise<string>
    invokeChannel?: (channel: string, ...args: unknown[]) => unknown
    sendChannel?: (channel: string, ...args: unknown[]) => void
    onEvent?: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => unknown
    removeAllListeners?: (channel: string) => void
    executeCommand?: (commandId: string) => Promise<void>
    getApplicationMenuTemplate?: () => MenuTemplate | Promise<MenuTemplate>
    getEditorContextMenuTemplate?: (params: Record<string, unknown>) => MenuTemplate | Promise<MenuTemplate>
    popupContextMenu?: (params: Record<string, unknown>) => Promise<void>
  }

  interface Window {
    __MARKTEXT_TAURI_BOOT__?: Partial<BootInfo>
    __MT_TEST_PLATFORM__?: TestPlatform
    // Set by the editor store at runtime; consumed by muya internals.
    DIRNAME: string
    marktext?: {
      env?: { windowId: number; type?: string | null; [key: string]: unknown }
      [key: string]: unknown
    }
  }
}

export {}
