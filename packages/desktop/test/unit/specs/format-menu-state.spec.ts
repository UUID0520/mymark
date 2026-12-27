import { describe, it, expect, vi } from 'vitest'

vi.hoisted(() => {
  Object.assign(window.__MT_TEST_PLATFORM__ ??= {}, {
    path: { sep: '/' }
  } satisfies TestPlatform)
})

import { createSelectionFormatState } from '@/store/editor'

describe('createSelectionFormatState', () => {
  it('keys html_tag tokens by their tag (u/sup/sub/mark), not "html_tag"', () => {
    const state = createSelectionFormatState([
      { type: 'html_tag', tag: 'u' },
      { type: 'html_tag', tag: 'sup' },
      { type: 'html_tag', tag: 'sub' },
      { type: 'html_tag', tag: 'mark' },
      { type: 'strong' }
    ])

    expect(state).toEqual({ u: true, sup: true, sub: true, mark: true, strong: true })
    expect(state.html_tag).toBeUndefined()
  })
})
