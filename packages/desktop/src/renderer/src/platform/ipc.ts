import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type {
  IpcInvokeChannels,
  IpcMainEventChannels,
  IpcSendChannels,
  PlantumlFetchResult
} from '@shared/types/ipc'
import type { MenuTemplate } from '@shared/types/menu'
import { assetUrlToFileUrl } from './assets'
import { getTestPlatform, isTauriRuntime } from './runtime'

export type EventSubscription = (() => void) & { ready: Promise<void> }

type IpcListener = (event: unknown, ...args: unknown[]) => void

// Channels whose listener accepts multiple positional arguments after `event`.
// Single-array payloads (e.g. `mt::state::documents-ended`) stay unwrapped.
const MULTI_ARG_CHANNELS = new Set<string>([
  'mt::new-untitled-tab',
  'mt::switch-tab-by-file_path',
  'mt::tab-save-failure',
  'mt::state::document-relocated'
])

const channelListeners = new Map<string, Set<IpcListener>>()
const tauriUnlistens = new Map<string, Promise<UnlistenFn>>()

const serializeIpcValue = (value: unknown): unknown => {
  if (value instanceof Uint8Array) {
    return Array.from(value)
  }
  if (value instanceof Map) {
    return Object.fromEntries(value)
  }
  if (Array.isArray(value)) {
    return value.map(serializeIpcValue)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeIpcValue(v)
      }
    }
    return out
  }
  return value
}

const serializeInvokeArgs = (channel: string, args: unknown[]): unknown[] => {
  if (channel === 'mt::clipboard::read-image-source' && typeof args[0] === 'string') {
    return [assetUrlToFileUrl(args[0])]
  }
  return args.map(serializeIpcValue)
}

const toUint8Array = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) return data
  if (Array.isArray(data)) return new Uint8Array(data as number[])
  return new Uint8Array()
}

const deserializeInvokeResult = (channel: string, args: unknown[], result: unknown): unknown => {
  if (channel === 'mt::keybinding-get-pref-keybindings' && result && typeof result === 'object') {
    const raw = result as {
      defaultKeybindings?: Map<string, string> | Record<string, string>
      userKeybindings?: Map<string, string> | Record<string, string>
    }
    const defaultKeybindings =
      raw.defaultKeybindings instanceof Map
        ? raw.defaultKeybindings
        : new Map(Object.entries(raw.defaultKeybindings ?? {}))
    const userKeybindings =
      raw.userKeybindings instanceof Map
        ? raw.userKeybindings
        : new Map(Object.entries(raw.userKeybindings ?? {}))
    return { defaultKeybindings, userKeybindings }
  }

  if (
    (channel === 'mt::clipboard::read-image-source' || channel === 'mt::diagram::fetch-plantuml') &&
    result &&
    typeof result === 'object'
  ) {
    const res = result as { ok?: boolean; mime?: string; data?: unknown; error?: string }
    if (res.ok && res.data !== undefined) {
      return {
        ...res,
        data: toUint8Array(res.data)
      }
    }
    return res
  }

  if (channel === 'mt::fs::read-file' && args[1] === undefined && Array.isArray(result)) {
    return new Uint8Array(result as number[])
  }

  return result
}

const unpackEventArgs = (channel: string, payload: unknown): unknown[] => {
  if (payload === null || payload === undefined) return []
  if (MULTI_ARG_CHANNELS.has(channel) && Array.isArray(payload)) return payload
  return [payload]
}

const ensureTauriListener = (channel: string): Promise<UnlistenFn> => {
  const existing = tauriUnlistens.get(channel)
  if (existing) return existing

  const subscription = listen(channel, (tauriEvent) => {
    const listeners = channelListeners.get(channel)
    if (!listeners || listeners.size === 0) return
    const args = unpackEventArgs(channel, tauriEvent.payload)
    const syntheticEvent = { sender: null }
    for (const listener of [...listeners]) {
      try {
        listener(syntheticEvent, ...args)
      } catch (err) {
        console.error(`Error in IPC listener for "${channel}":`, err)
      }
    }
  })
    .then((unlisten) => {
      // Unregister immediately if every subscriber detached before `listen()` settled.
      const listeners = channelListeners.get(channel)
      if (!listeners || listeners.size === 0) {
        tauriUnlistens.delete(channel)
        unlisten()
        return () => {}
      }
      return unlisten
    })
    .catch((err) => {
      tauriUnlistens.delete(channel)
      console.error(`Failed to subscribe to Tauri event "${channel}":`, err)
      return () => {}
    })

  tauriUnlistens.set(channel, subscription)
  return subscription
}

const removeListener = (channel: string, listener: IpcListener): void => {
  const listeners = channelListeners.get(channel)
  if (!listeners) return
  listeners.delete(listener)
  if (listeners.size === 0) {
    channelListeners.delete(channel)
    const unlistenPromise = tauriUnlistens.get(channel)
    if (unlistenPromise) {
      tauriUnlistens.delete(channel)
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {})
    }
  }
}

export const toSubscription = (
  unsub: (() => void) | unknown,
  ready: Promise<void> = Promise.resolve()
): EventSubscription => {
  const fn = typeof unsub === 'function' ? (unsub as () => void) : () => {}
  const sub = (() => fn()) as EventSubscription
  sub.ready = ready
  return sub
}

export function onEvent<K extends keyof IpcMainEventChannels>(
  channel: K,
  listener: (event: unknown, ...args: IpcMainEventChannels[K]) => void
): EventSubscription
export function onEvent(channel: string, listener: IpcListener): EventSubscription
export function onEvent(channel: string, listener: IpcListener): EventSubscription {
  if (!isTauriRuntime()) {
    const sub = getTestPlatform()?.onEvent?.(channel, listener)
    return typeof sub === 'function' && 'ready' in sub
      ? (sub as EventSubscription)
      : toSubscription(sub)
  }

  let listeners = channelListeners.get(channel)
  if (!listeners) {
    listeners = new Set()
    channelListeners.set(channel, listeners)
  }
  listeners.add(listener)
  const ready = ensureTauriListener(channel).then(() => undefined)
  return toSubscription(() => removeListener(channel, listener), ready)
}

export function onceEvent<K extends keyof IpcMainEventChannels>(
  channel: K,
  listener: (event: unknown, ...args: IpcMainEventChannels[K]) => void
): EventSubscription
export function onceEvent(channel: string, listener: IpcListener): EventSubscription
export function onceEvent(channel: string, listener: IpcListener): EventSubscription {
  let sub: EventSubscription | null = null
  const wrapped: IpcListener = (event, ...args) => {
    sub?.()
    listener(event, ...args)
  }
  sub = onEvent(channel, wrapped)
  return sub
}

export const removeAllListeners = (channel: keyof IpcMainEventChannels | string): void => {
  const key = channel as string
  if (!isTauriRuntime()) {
    getTestPlatform()?.removeAllListeners?.(key)
    return
  }

  channelListeners.delete(key)
  const unlistenPromise = tauriUnlistens.get(key)
  if (unlistenPromise) {
    tauriUnlistens.delete(key)
    void unlistenPromise.then((unlisten) => unlisten()).catch(() => {})
  }
}

export const invokeChannel = <K extends keyof IpcInvokeChannels>(
  channel: K,
  ...args: IpcInvokeChannels[K]['args']
): Promise<IpcInvokeChannels[K]['ret']> => {
  if (!isTauriRuntime()) {
    return Promise.resolve(
      getTestPlatform()?.invokeChannel?.(channel, ...args) as IpcInvokeChannels[K]['ret']
    )
  }

  const rawArgs = args as unknown[]
  const serialized = serializeInvokeArgs(channel, rawArgs)
  return invoke<unknown>('mt_invoke', { channel, args: serialized }).then(
    (result) => deserializeInvokeResult(channel, rawArgs, result) as IpcInvokeChannels[K]['ret']
  )
}

export const sendChannel = <K extends keyof IpcSendChannels>(
  channel: K,
  ...args: IpcSendChannels[K]
): void => {
  if (!isTauriRuntime()) {
    getTestPlatform()?.sendChannel?.(channel, ...args)
    return
  }

  const serialized = (args as unknown[]).map(serializeIpcValue)
  void invoke('mt_send', { channel, args: serialized }).catch(() => {})
}

export const executeCommand = async(commandId: string): Promise<void> => {
  if (!isTauriRuntime()) {
    await getTestPlatform()?.executeCommand?.(commandId)
    return
  }
  await invoke<void>('mt_execute_command', { commandId })
}

export const getApplicationMenuTemplate = async(): Promise<MenuTemplate> => {
  if (!isTauriRuntime()) {
    const res = await getTestPlatform()?.getApplicationMenuTemplate?.()
    return Array.isArray(res) ? res : []
  }
  const res = await invoke<MenuTemplate>('mt_get_application_menu_template')
  return Array.isArray(res) ? res : []
}

export const getEditorContextMenuTemplate = async(
  params: Record<string, unknown>
): Promise<MenuTemplate> => {
  if (!isTauriRuntime()) {
    const res = await getTestPlatform()?.getEditorContextMenuTemplate?.(params)
    return Array.isArray(res) ? res : []
  }
  const res = await invoke<MenuTemplate>('mt_get_editor_context_menu_template', { params })
  return Array.isArray(res) ? res : []
}

export const popupContextMenu = async(params: Record<string, unknown>): Promise<void> => {
  if (!isTauriRuntime()) {
    await getTestPlatform()?.popupContextMenu?.(params)
    return
  }
  await invoke<void>('mt_context_menu_popup', { params })
}

export const parseBinaryMimeResponse = (raw: ArrayBuffer | Uint8Array): PlantumlFetchResult => {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
  const sep = bytes.indexOf(0)
  if (sep <= 0) {
    return { ok: false, error: 'Invalid binary image response' }
  }
  const mime = new TextDecoder('utf-8').decode(bytes.subarray(0, sep))
  return { ok: true, mime, data: bytes.slice(sep + 1) }
}
