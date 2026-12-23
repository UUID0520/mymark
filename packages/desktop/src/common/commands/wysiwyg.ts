export const wysiwygEditCommands = [
  ['edit.move-block-up', 'menu.edit.moveBlockUp'],
  ['edit.move-block-down', 'menu.edit.moveBlockDown'],
  ['edit.delete-range', 'menu.edit.deleteRange'],
  ['edit.select-table-cell', 'menu.edit.selectTableCell'],
  ['edit.select-table-row', 'menu.edit.selectTableRow']
] as const

export const isWysiwygEditCommand = (id: string): boolean =>
  wysiwygEditCommands.some(([command]) => command === id)
