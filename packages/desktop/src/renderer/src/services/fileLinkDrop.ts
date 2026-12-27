import bus from '@/bus'

interface FileLinkDropTarget {
  mode: 'wysiwyg' | 'source'
  documentId: string
}

export interface FileLinkDrop extends FileLinkDropTarget {
  paths: string[]
  point: { x: number; y: number }
}

export const fileLinkDropTarget = (target: EventTarget | null): FileLinkDropTarget | null => {
  if (!(target instanceof Element) || target.closest('.el-overlay, .import-dialog')) return null
  const rendered = target.closest('.mu-editor[contenteditable="true"]')
  const source = target.closest('.CodeMirror:not(.CodeMirror-readonly)')
  const editor = rendered ?? source
  const documentId = editor?.closest<HTMLElement>('[data-drop-document-id]')?.dataset.dropDocumentId
  return documentId ? { mode: rendered ? 'wysiwyg' : 'source', documentId } : null
}

export const insertFileLinks = (target: FileLinkDropTarget, paths: string[], x: number, y: number): void => {
  bus.emit('drop-file-links', { ...target, paths, point: { x, y } } satisfies FileLinkDrop)
}
