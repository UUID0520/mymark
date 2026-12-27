import { invoke } from '@tauri-apps/api/core'
import type { PlantumlFetchResult } from '@shared/types/ipc'
import type { UploadRequest } from '@shared/types/images'
import { invokeChannel, parseBinaryMimeResponse } from './ipc'
import { getTestPlatform, isTauriRuntime } from './runtime'

export const commandExists: CommandExistsAPI = {
  exists: (name: string) => {
    const mock = getTestPlatform()?.commandExists?.exists
    if (mock) return mock(name)
    return invokeChannel('mt::cmd::exists', name)
  }
}

export const i18nAPI: I18nUtilsAPI = {
  loadTranslations: (language: string) => {
    const mock = getTestPlatform()?.i18nAPI?.loadTranslations
    if (mock) return mock(language)
    return invokeChannel('mt::i18n::load', language)
  }
}

export const uploaderAPI: UploaderAPI = {
  uploadImage: (req: UploadRequest) => {
    const mock = getTestPlatform()?.uploaderAPI?.uploadImage
    if (mock) return mock(req)
    return invokeChannel('mt::uploader::upload', req)
  }
}

export const fontsAPI: FontsAPI = {
  list: () => {
    const mock = getTestPlatform()?.fontsAPI?.list
    if (mock) return mock()
    return invokeChannel('mt::fonts::list')
  }
}

export const diagramAPI: DiagramAPI = {
  fetchPlantuml: async(
    server: string,
    encoded: string,
    format: 'svg' | 'png'
  ): Promise<PlantumlFetchResult> => {
    const mock = getTestPlatform()?.diagramAPI?.fetchPlantuml
    if (mock) return mock(server, encoded, format)
    if (!isTauriRuntime()) {
      return invokeChannel('mt::diagram::fetch-plantuml', server, encoded, format)
    }
    try {
      const raw = await invoke<ArrayBuffer>('mt_fetch_plantuml', {
        server,
        encoded,
        format
      })
      return parseBinaryMimeResponse(raw)
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
}

export const fetchLinkHtml = (url: string): Promise<string> => {
  const mock = getTestPlatform()?.fetchLinkHtml
  if (mock) return mock(url)
  return invokeChannel('mt::link::fetch-html', url)
}
