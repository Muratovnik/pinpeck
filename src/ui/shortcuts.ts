export function withShortcut(label: string, shortcut?: string) {
  return shortcut ? label + ' · ' + shortcut : label
}

export async function browserShortcuts() {
  const commands = await chrome.commands.getAll()
  const key = (name: string) => commands.find((c) => c.name === name)?.shortcut ?? ''
  return {
    toggleShortcut: key('annotate'),
    freezeShortcut: key('freeze'),
    interactShortcut: key('interact'),
  }
}

export type BrowserShortcuts = Awaited<ReturnType<typeof browserShortcuts>>

export function selectionArrow(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
  const step = e.shiftKey ? 10 : 1
  switch (e.key) {
    case 'ArrowLeft':
      return { dx: -step, dy: 0 }
    case 'ArrowRight':
      return { dx: step, dy: 0 }
    case 'ArrowUp':
      return { dx: 0, dy: -step }
    case 'ArrowDown':
      return { dx: 0, dy: step }
  }
}

export const modifier = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'
export const shortcuts = {
  undo: modifier + '+Z',
  redo: modifier + '+Shift+Z / ' + modifier + '+Y',
  save: modifier + '+Enter',
  delete: 'Delete / Backspace',
  escape: 'Esc',
}
