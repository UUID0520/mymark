import mitt, { type Emitter } from 'mitt'
import type { FileLinkDrop } from '@/services/fileLinkDrop'

// mitt payloads are individual values; BusEvents tuple shapes would change the existing callback contract.
const emitter: Emitter<Record<string, unknown> & { 'drop-file-links': FileLinkDrop }> = mitt()

export default emitter
