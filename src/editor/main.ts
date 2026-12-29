import { client } from '#src/bridge/client.ts'
import { createEditor } from '#src/ui/index.ts'
import { workspace, type Continuation } from '#src/editor/workspace.ts'
import type { Left } from '#src/editor/state.ts'
import { layer } from '#src/editor/layer.ts'

/** The editor can be asked for before the parser has come to the body. A drawing never has one. */
function body() {
  return new Promise<boolean>((resolve) => {
    const done = new AbortController()
    const look = () => {
      if (!document.body && document.readyState === 'loading') return
      observer.disconnect()
      done.abort()
      resolve(!!document.body)
    }
    const observer = new MutationObserver(look)
    observer.observe(document, { childList: true, subtree: true })
    document.addEventListener('readystatechange', look, { signal: done.signal })
    look()
  })
}

function listen() {
  let current: ReturnType<typeof workspace> | undefined,
    opening: false | 'page' | 'panel' = false,
    freezing = false
  async function activate(frozen: boolean, panelOpened?: boolean, left?: Left) {
    if (current) return left ? undefined : current.activate(frozen)
    freezing ||= frozen
    if (opening || !/^https?:$/.test(location.protocol)) return
    opening = left?.placement === 'panel' ? 'panel' : 'page'
    // The next reload can come before the editor is there to hand itself over.
    const gone = new AbortController()
    if (left) window.addEventListener('pagehide', () => client.leave(left), { signal: gone.signal })
    try {
      const [prefs, ready] = await Promise.all([client.preferences(), body()])
      if (!ready) return
      const surface = layer()
      const ui = createEditor(surface.editor, (action) => current?.dispatch(action), false, left?.collapsed)
      const session = prefs.native ? client.keepOpen() : undefined
      const end = () => {
        session?.disconnect()
        current = undefined
        delete runtime.pinpeckAdd
      }
      const open = async (previous?: Continuation) => {
        const editor = workspace(prefs, surface, ui, end, (next) => void open(next), previous)
        current = editor
        runtime.pinpeckAdd = editor.addElement
        try {
          await editor.start(freezing, panelOpened)
        } catch (error) {
          editor.close()
          console.error('Pinpeck', error)
        }
      }
      const opened = open(left && { ...left, notes: [], comment: '' })
      gone.abort()
      freezing = false
      await opened
    } catch (error) {
      console.error('Pinpeck', error)
    } finally {
      gone.abort()
      opening = false
      freezing = false
    }
  }
  client.connect(
    activate,
    (a) => current?.dispatch(a),
    () => current?.detached(),
    () => current?.surface ?? opening,
    (rows, shortcuts, local) => current?.updateNotes(rows, shortcuts, local),
  )
}

const runtime = globalThis as typeof globalThis & {
  pinpeckListening?: boolean
  pinpeckAdd?: ReturnType<typeof workspace>['addElement']
}
if (!runtime.pinpeckListening) {
  runtime.pinpeckListening = true
  listen()
}
