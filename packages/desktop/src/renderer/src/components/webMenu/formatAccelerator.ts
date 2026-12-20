const MAC_MODIFIER_MAP: Record<string, string> = {
  commandorcontrol: '⌘',
  cmdorctrl: '⌘',
  command: '⌘',
  cmd: '⌘',
  super: '⌘',
  meta: '⌘',
  control: '⌃',
  ctrl: '⌃',
  alt: '⌥',
  option: '⌥',
  altgr: 'AltGr',
  shift: '⇧'
}

const DEFAULT_MODIFIER_MAP: Record<string, string> = {
  commandorcontrol: 'Ctrl',
  cmdorctrl: 'Ctrl',
  command: 'Super',
  cmd: 'Super',
  super: 'Super',
  meta: 'Super',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift'
}

const KEY_ALIAS_MAP: Record<string, string> = {
  plus: '+',
  equal: '=',
  equals: '=',
  minus: '-',
  comma: ',',
  period: '.',
  slash: '/',
  backslash: '\\',
  backquote: '`',
  semicolon: ';',
  quote: "'",
  bracketleft: '[',
  bracketright: ']',
  space: 'Space',
  up: '↑',
  arrowup: '↑',
  down: '↓',
  arrowdown: '↓',
  left: '←',
  arrowleft: '←',
  right: '→',
  arrowright: '→',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  home: 'Home',
  end: 'End',
  insert: 'Ins'
}

const MAC_KEY_ALIAS_MAP: Record<string, string> = {
  tab: '⇥',
  enter: '↩',
  return: '↩',
  escape: '⎋',
  esc: '⎋',
  backspace: '⌫',
  delete: '⌦',
  del: '⌦'
}

const DEFAULT_KEY_ALIAS_MAP: Record<string, string> = {
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Esc',
  esc: 'Esc',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete'
}

export const formatMenuLabel = (raw: string): string => {
  if (!raw) return ''
  // Split on escaped `&&` first so literal ampersands survive mnemonic stripping.
  return raw
    .split('&&')
    .map((segment) =>
      segment
        .replace(/[ \t]*\(&[A-Za-z0-9]\)/g, '')
        .replace(/&(?=[A-Za-z0-9])/g, '')
    )
    .join('&')
}

const tokenizeAccelerator = (raw: string): string[] => {
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed === '+') return ['+']

  const parts = trimmed.split('+')
  const tokens: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const part = (parts[i] ?? '').trim()
    const nextPart = parts[i + 1]?.trim()
    // Electron/Tauri may serialize a literal `+` key as `Ctrl++` -> `['Ctrl', '', '']`.
    if (part === '' && nextPart === '') {
      tokens.push('+')
      i += 1
    } else if (part.length > 0) {
      tokens.push(part)
    }
  }
  return tokens
}

export const formatAccelerator = (raw: string | undefined, mac: boolean): string => {
  if (!raw) return ''
  const tokens = tokenizeAccelerator(raw)
  if (tokens.length === 0) return ''

  const modifierMap = mac ? MAC_MODIFIER_MAP : DEFAULT_MODIFIER_MAP
  const platformKeyMap = mac ? MAC_KEY_ALIAS_MAP : DEFAULT_KEY_ALIAS_MAP

  const formatted = tokens.map((token) => {
    const lower = token.toLowerCase()
    if (modifierMap[lower]) return modifierMap[lower]
    if (platformKeyMap[lower]) return platformKeyMap[lower]
    if (KEY_ALIAS_MAP[lower]) return KEY_ALIAS_MAP[lower]
    if (/^[a-z]$/.test(lower)) return lower.toUpperCase()
    return token
  })

  return mac ? formatted.join('') : formatted.join('+')
}
