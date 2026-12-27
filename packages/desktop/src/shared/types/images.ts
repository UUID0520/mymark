export type ImageOperation = 'move-selected' | 'trash-selected' | 'upload-selected' |
  'copy-local' | 'move-local' | 'archive' | 'download-remote' | 'upload-local'

export interface ImagePathCandidate {
  file: string
  type: 'directory' | 'file'
}

export interface ImageOperationRequest {
  operation: ImageOperation
  documentId: string
  pathname: string
  markdown: string
  siteRoot?: string
  imageOffset?: number
  uploadPreferences?: UploadPreferences
}

export interface ImageOperationResult {
  markdown: string
  succeeded: number
  failed: Array<{ source: string; reason: string }>
  persisted: boolean
}

export interface UploadPreferences {
  currentUploader: string
  cliScript?: string
}

export type UploadRequest = { pathname: string; preferences: UploadPreferences } & (
  { isPath: true; image: string } |
  { isPath: false; image: { data: Uint8Array; name: string } }
)
