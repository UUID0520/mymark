import { ElMessageBox } from 'element-plus'
import { t } from '../i18n'
import { useEditorStore } from '../store/editor'
import { usePreferencesStore } from '../store/preferences'
import { getDocumentImageFolder } from '../util/documentImageFolder'
import notice from './notification'

let pendingDrop = false

export const beforeImageDrop = (): Promise<boolean> | undefined => {
  const editorStore = useEditorStore()
  const file = editorStore.currentFile
  const preferences = usePreferencesStore()
  if (!file) return
  const documentFolder = getDocumentImageFolder(file.markdown ?? '', file.pathname, file.isPendingCreation)
  const needsDocumentSave = documentFolder?.kind === 'unsaved'
  const needsGlobalSave = preferences.imageInsertAction === 'folder' &&
    preferences.imagePreferRelativeDirectory && (!file.pathname || file.isPendingCreation)
  if (!needsDocumentSave && !needsGlobalSave) {
    return documentFolder ? Promise.resolve(!file.readOnly && !file.modeChanging) : undefined
  }
  if (pendingDrop || file.readOnly || file.modeChanging) return Promise.resolve(false)
  const isCurrentDocument = () => editorStore.currentFile?.id === file.id &&
    !editorStore.currentFile.readOnly && !editorStore.currentFile.modeChanging

  pendingDrop = true
  const message = needsDocumentSave ? 'editor.imageDrop.saveDocumentFolderMessage' : 'editor.imageDrop.saveMessage'
  return ElMessageBox.confirm(t(message), t('editor.imageDrop.saveTitle'), {
    confirmButtonText: t('dialog.save'),
    cancelButtonText: t('common.cancel'),
    closeOnClickModal: false
  }).then(async() => {
    if (!isCurrentDocument()) return false
    const result = await editorStore.FILE_SAVE({ waitForResult: true })
    return !!result && result.status !== 'failed' && (!needsDocumentSave || result.status === 'saved') &&
      isCurrentDocument()
  }, (reason) => {
    if (reason !== 'cancel' && reason !== 'close') throw reason
    return !needsDocumentSave && isCurrentDocument()
  }).catch((error) => {
    console.error('Unable to prepare image drop:', error)
    void notice.notify({ title: t('editor.imageDrop.failed'), type: 'error' })
    return false
  }).finally(() => { pendingDrop = false })
}
