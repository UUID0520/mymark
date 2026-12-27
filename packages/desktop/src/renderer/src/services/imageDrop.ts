import { ElMessageBox } from 'element-plus'
import { t } from '../i18n'
import { useEditorStore } from '../store/editor'
import { usePreferencesStore } from '../store/preferences'
import { getDocumentImageFolder, usesFilenameAssets } from '../util/documentImageFolder'
import notice from './notification'

let pendingImageSave = false

export const beforeImageInsert = (trigger: 'drop' | 'paste'): Promise<boolean> | undefined => {
  const editorStore = useEditorStore()
  const file = editorStore.currentFile
  const preferences = usePreferencesStore()
  if (!file) return
  const filenameAssets = preferences.imageInsertAction !== 'upload' && usesFilenameAssets(preferences)
  if (trigger === 'paste' && !filenameAssets) return
  const documentFolder = getDocumentImageFolder(file.markdown ?? '', file.pathname, file.isPendingCreation)
  const unsaved = !file.pathname || file.isPendingCreation
  const needsDocumentSave = documentFolder?.kind === 'unsaved' || (filenameAssets && unsaved)
  const prefersRelativeFolder = preferences.imageInsertAction === 'folder' && preferences.imagePreferRelativeDirectory
  if (!needsDocumentSave && !(prefersRelativeFolder && unsaved)) {
    return documentFolder ? Promise.resolve(!file.readOnly && !file.modeChanging) : undefined
  }
  if (pendingImageSave || file.readOnly || file.modeChanging) return Promise.resolve(false)
  const isCurrentDocument = () => editorStore.currentFile?.id === file.id &&
    !editorStore.currentFile.readOnly && !editorStore.currentFile.modeChanging

  pendingImageSave = true
  const message = documentFolder?.kind === 'unsaved' ? 'editor.imageDrop.saveDocumentFolderMessage'
    : filenameAssets ? 'editor.imageDrop.saveFilenameAssetsMessage' : 'editor.imageDrop.saveMessage'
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
    console.error('Unable to prepare image insertion:', error)
    void notice.notify({ title: t('editor.imageDrop.failed'), type: 'error' })
    return false
  }).finally(() => { pendingImageSave = false })
}
