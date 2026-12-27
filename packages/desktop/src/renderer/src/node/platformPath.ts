import { platformPath } from '@/platform'

// Vite resolves bare `path` imports in shared filesystem helpers here so their
// separators match the paths sent by the native watcher.
export default platformPath
