import { speechState, type Speech, type SpeechAction } from '#src/model/speech.ts'
import { fetchModel, onBroken, removeModel } from '#src/voice/document.ts'

let turn: Promise<unknown> = Promise.resolve()
/** Changes come from the settings of several tabs and from the download, so they wait for each other. */
function change(next: (state: Speech) => Speech) {
  const changed = turn.then(async () => {
    const speech = next(await speechState())
    await chrome.storage.local.set({ speech })
    return speech
  })
  turn = changed.catch(() => {})
  return changed
}

function load() {
  void fetchModel((event) => {
    void change((state) => {
      // It was switched off meanwhile.
      if (state.model !== 'loading') return state
      if ('done' in event) return { ...state, done: event.done }
      return { on: state.on, model: 'ready' in event ? 'ready' : 'failed' }
    })
  })
}

export async function speech(action: SpeechAction) {
  if (action === 'on' || action === 'retry') {
    const { model } = await speechState()
    if (action === 'on' && model === 'ready') return void (await change((state) => ({ ...state, on: true })))
    await change(() => ({ on: true, model: 'loading' }))
    return load()
  }
  const { model } = await speechState()
  const keeps = action === 'off' && model === 'ready'
  await change(() => ({ on: false, ...(keeps && { model }) }))
  if (!keeps) await removeModel()
}

/** For every start of the background worker. */
export async function watchSpeech() {
  onBroken(() => {
    void change((state) => (state.model === 'ready' ? { on: state.on, model: 'failed' } : state))
  })
  // The browser closed, or the extension was updated, in the middle of the download.
  if ((await speechState()).model === 'loading') load()
}
