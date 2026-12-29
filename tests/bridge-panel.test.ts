import test from 'node:test'
import assert from 'node:assert/strict'
import { client, type PanelState } from '#src/bridge/client.ts'
import type { EditorState, EditorAction } from '#src/editor/state.ts'
import { recording, roomForRecordings, type VoiceState } from '#src/voice/recording.ts'
import { clipKey } from '#src/model/words.ts'
import type { VoiceEvent } from '#src/voice/protocol.ts'
import { connectVoice, recordingKept } from '#src/voice/worker.ts'
import { spokenWords } from '#src/voice/words.ts'

function event<T extends unknown[]>() {
  const handlers: ((...args: T) => void)[] = []
  return {
    addListener(callback: (...args: T) => void) {
      handlers.push(callback)
    },
    fire(...args: T) {
      for (const callback of handlers) callback(...args)
    },
  }
}

test('repeated activation, late panel connection, replacement and disconnect', async (t) => {
  const onConnect = event<[unknown]>()
  const onMessage = event<[unknown, unknown, (response: boolean) => void]>()
  const getURL = (path: string) => 'chrome-extension://example/' + path
  let open = false
  const probes: string[] = []
  const runtime = {
    id: 'example',
    getURL,
    onConnect,
    onMessage,
    sendMessage: async ({ pinpeck }: { pinpeck: string }) => {
      probes.push(pinpeck)
      return { value: open }
    },
  }
  Object.assign(globalThis, { chrome: { runtime } })
  try {
    let disconnected = 0
    const actions: EditorAction[] = []
    const activations: boolean[] = []
    for (let i = 0; i < 2; i++)
      client.connect(
        (value) => activations.push(value),
        (action) => actions.push(action),
        () => disconnected++,
      )
    onMessage.fire({ pinpeck: 'activate', freeze: true }, { id: 'example' }, () => {})
    assert.deepEqual(activations, [true])
    onMessage.fire({ pinpeck: 'interact' }, { id: 'foreign' }, () => {})
    assert.equal(actions.length, 0)
    onMessage.fire({ pinpeck: 'interact' }, { id: 'example' }, () => {})
    assert.deepEqual(actions.splice(0), [{ type: 'interact' }])
    assert.deepEqual(activations, [true])
    const panel = (url: string) => {
      const states: PanelState[] = []
      const port = {
        name: 'pinpeck-panel',
        sender: { url },
        states,
        postMessage: (value: PanelState) => states.push(value),
        onMessage: event<[{ visit: number; action: EditorAction; number?: number }]>(),
        onDisconnect: event<[]>(),
        disconnect() {
          this.onDisconnect.fire()
        },
      }
      onConnect.fire(port)
      return port
    }
    const current = { comment: 'editing' } as EditorState
    client.publish(current, 1)
    const unrelated = panel(getURL('other.html'))
    assert.deepEqual(unrelated.states, [])
    const first = panel(getURL('panel.html?tab=11'))
    assert.deepEqual(first.states, [{ state: current, visit: 1, answered: 0 }])
    const second = panel(getURL('panel.html?tab=11'))
    first.onMessage.fire({ visit: 1, action: { type: 'close' } })
    client.publish(current, 2)
    second.onMessage.fire({ visit: 1, action: { type: 'close' } })
    second.onMessage.fire({ visit: 2, action: { type: 'save' }, number: 4 })
    client.publish(current, 2)
    assert.equal(second.states.at(-1)?.answered, 4, 'the panel keeps what was typed after that')
    assert.deepEqual(actions, [{ type: 'save' }])
    assert.equal(disconnected, 0)
    second.disconnect()
    assert.equal(disconnected, 1)
    assert.deepEqual(panel(getURL('panel.html?tab=11')).states, [])

    // Files are megabytes. They go to a panel once, not with every key.
    const files = [{ name: 'a.png' }] as unknown as EditorState['files']
    const third = panel(getURL('panel.html?tab=11'))
    client.publish({ comment: 'a', files } as EditorState, 3)
    client.publish({ comment: 'ab', files } as EditorState, 3)
    client.publish({ comment: 'ab', files: [...files] } as EditorState, 3)
    assert.deepEqual(third.states, [
      { visit: 3, state: { comment: 'a', files }, answered: 0 },
      { visit: 3, state: { comment: 'ab' }, kept: ['files'], answered: 0 },
      { visit: 3, state: { comment: 'ab', files }, answered: 0 },
    ])
    assert.deepEqual(panel(getURL('panel.html?tab=11')).states, [
      { visit: 3, state: { comment: 'ab', files }, answered: 0 },
    ])
    client.closePanel()
    assert.equal(disconnected, 1)

    // Closing before the panel script loads leaves neither a port nor a Chrome close event.
    probes.length = 0
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
    const sample = async () => {
      t.mock.timers.tick(1000)
      await new Promise<void>((resolve) => setImmediate(resolve))
    }
    client.publish(current, 4)
    await sample()
    assert.equal(disconnected, 1, 'not created yet')
    open = true
    await sample()
    assert.equal(disconnected, 1, 'the document appeared without another render')
    open = false
    await sample()
    assert.equal(disconnected, 2, 'closed while loading')
    await sample()
    assert.deepEqual(probes, ['panelOpen', 'panelOpen', 'panelOpen'], 'no more polling')
    const late = panel(getURL('panel.html?tab=11'))
    assert.deepEqual(late.states, [])
    client.closePanel()

    // A reply in flight belongs to the old opening, even if a new one is still waiting for its port.
    open = true
    client.publish(current, 5)
    await sample()
    open = false
    t.mock.timers.tick(1000)
    client.closePanel()
    client.publish(current, 6)
    await sample()
    assert.equal(disconnected, 2)
    assert.equal(panel(getURL('panel.html?tab=11')).states.at(-1)?.visit, 6)
    client.closePanel()

    // The entire lifetime of the document can fall between two probes.
    client.publish(current, 7)
    await sample()
    assert.equal(disconnected, 2)
    for (let i = 0; i < 4; i++) await sample()
    assert.equal(disconnected, 3, 'closed before the first positive reply')
    assert.deepEqual(panel(getURL('panel.html?tab=11')).states, [])
    client.closePanel()

    open = true
    client.publish(current, 8)
    for (let i = 0; i < 6; i++) await sample()
    assert.equal(panel(getURL('panel.html?tab=11')).states.at(-1)?.visit, 8, 'slow panel script')
    client.closePanel()
  } finally {
    Reflect.deleteProperty(globalThis, 'chrome')
  }
})

test('closing the editor keeps speech unless the recording was cancelled', async (t) => {
  const clip = { mimeType: 'audio/wav', data: 'voice' } as const
  const document = new EventTarget()
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    Reflect.deleteProperty(globalThis, 'document')
  })
  const cases = [
    { name: 'stopped before closing', finish: false, close: 'keep', sent: ['stop'], reply: { clip } },
    { name: 'closed while recording', close: 'keep', sent: ['stop'], reply: { clip } },
    { name: 'the file failed', close: 'keep', sent: ['stop'], reply: { error: 'EncodingError' } },
    // Without a cancel the worker finishes the file for the page that has gone.
    { name: 'page unloaded', close: 'leave', sent: ['disconnect'] },
    { name: 'cancelled before closing', finish: true, close: 'keep', sent: ['cancel', 'disconnect'] },
    {
      name: 'closed before the microphone opened',
      waiting: true,
      close: 'keep',
      sent: ['cancel', 'disconnect'],
    },
    { name: 'editor failed to open', close: 'cancel', sent: ['cancel', 'disconnect'] },
  ] as const
  for (const item of cases) {
    const onMessage = event<[VoiceEvent]>()
    const commands: string[] = []
    const port = {
      onMessage,
      onDisconnect: event<[]>(),
      postMessage: (command: string) => commands.push(command),
      disconnect: () => commands.push('disconnect'),
    }
    Object.assign(globalThis, { document, chrome: { runtime: { connect: () => port } } })
    const state: VoiceState = { recordings: [], spoken: {} }
    const voice = recording(
      state,
      spokenWords(() => {}),
      () => {},
    )
    const done = voice.start()
    if (!('waiting' in item)) onMessage.fire({ recording: true })
    if ('finish' in item) voice.finish(item.finish)
    const pending = voice.destroy(item.close)
    assert.deepEqual(commands, item.sent, item.name)
    if ('reply' in item) {
      onMessage.fire(item.reply)
      assert.deepEqual(await pending, 'clip' in item.reply ? clip : undefined, item.name)
    } else assert.equal(await pending, undefined, item.name)
    await done
    assert.deepEqual(state.recordings, [])
    assert.equal(commands.at(-1), 'disconnect')
  }
})

test('a pause shows once the recorder confirms it, and only speech counts', async (t) => {
  const first = { mimeType: 'audio/wav', data: 'first' } as const
  const second = { mimeType: 'audio/wav', data: 'second' } as const
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    Reflect.deleteProperty(globalThis, 'document')
  })
  const onMessage = event<[VoiceEvent]>()
  const commands: string[] = []
  const port = {
    onMessage,
    onDisconnect: event<[]>(),
    postMessage: (command: string) => commands.push(command),
    disconnect: () => {},
  }
  const runtime = { connect: () => port }
  Object.assign(globalThis, { document: new EventTarget(), chrome: { runtime } })
  const state: VoiceState = { recordings: [first], spoken: {} }
  const voice = recording(
    state,
    spokenWords(() => {}),
    () => {},
  )
  const length = () => {
    assert.ok(typeof state.voice === 'object')
    return (state.voice.paused ?? Date.now()) - state.voice.started
  }
  const done = voice.start()
  voice.pause()
  assert.deepEqual(commands, [], 'nothing to pause before the microphone opens')
  onMessage.fire({ recording: true })
  t.mock.timers.tick(3000)
  voice.pause()
  assert.equal(length(), 3000)
  t.mock.timers.tick(100)
  assert.equal(length(), 3100, 'it still records until the answer')
  onMessage.fire({ paused: true })
  t.mock.timers.tick(60_000)
  assert.equal(length(), 3100)
  voice.pause()
  onMessage.fire({ paused: false })
  t.mock.timers.tick(2000)
  assert.equal(length(), 5100)
  voice.pause()
  onMessage.fire({ paused: true })
  voice.finish(false)
  onMessage.fire({ clip: second })
  await done
  assert.deepEqual(commands, ['pause', 'resume', 'pause', 'stop'])
  assert.deepEqual(state.recordings, [first, second])
  assert.equal(state.voice, undefined)
  assert.equal(roomForRecordings(state), 2)
})

const nothing = { addListener() {}, removeListener() {} }
function voicePort(name: string, sender: object) {
  const commands: any[] = []
  return {
    name,
    sender: { id: 'example', ...sender },
    commands,
    onMessage: event<[unknown]>(),
    onDisconnect: event<[]>(),
    postMessage: (value: unknown) => commands.push(value),
    disconnect: () => commands.push('disconnect'),
  }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
/** The background worker with an editor connected to it, and the offscreen document it opens. */
async function backgroundVoice(name: string, { speech, place }: { speech?: object; place?: object } = {}) {
  let url = ''
  Object.assign(globalThis, {
    chrome: {
      runtime: { id: 'example', getURL: (path: string) => 'chrome-extension://example/' + path },
      tabs: { onActivated: nothing },
      storage: { local: { get: async (key: string) => (key === 'speech' ? { speech } : {}) } },
      offscreen: {
        Reason: { USER_MEDIA: 'USER_MEDIA', WORKERS: 'WORKERS' },
        hasDocument: async () => false,
        createDocument: async (options: { url: string }) => void (url = options.url),
      },
    },
  })
  const kept: unknown[] = []
  const connect = (port: unknown) =>
    connectVoice(port as chrome.runtime.Port, async (...args) => void kept.push(args))
  // The address of the port is that of the first load, not of the page the app shows now.
  const editor = voicePort(name, { url: 'http://localhost/', tab: { id: 1, windowId: 1 } })
  connect(editor)
  if (place) editor.onMessage.fire(place)
  while (!url) await settle()
  const host = voicePort('voice-host', { url })
  connect(host)
  while (!host.commands.length) await settle()
  const [{ id, record }] = host.commands
  return {
    editor,
    kept,
    record,
    tell: (event: unknown) => host.onMessage.fire({ id, event }),
    async last() {
      await settle()
      const { id: to, ...command } = host.commands.at(-1)
      assert.equal(to, id)
      return command
    },
    close: () => host.onDisconnect.fire(),
  }
}

test('the worker adds a recording to the draft of a page that was unloaded', async (t) => {
  const clip = { mimeType: 'audio/webm', data: 'voice' } as const
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'))
  const page = 'http://localhost/board'
  const place = { page, revision: 'last' }
  // A comment on a picture pin has no draft of its own.
  for (const [cancelled, unplaced] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    const { editor, kept, tell, last, close } = await backgroundVoice('voice-en', {
      place: unplaced ? undefined : place,
    })
    tell({ recording: true })
    editor.onMessage.fire('pause')
    assert.deepEqual(await last(), { press: 'pause' })
    tell({ paused: true })
    if (cancelled) editor.onMessage.fire('cancel')
    editor.onDisconnect.fire()
    const saving = recordingKept(page)
    if (cancelled || unplaced) {
      assert.equal(saving, undefined)
      assert.deepEqual(await last(), { drop: true })
    } else {
      assert.equal(recordingKept(page + '\nsecond'), saving)
      assert.deepEqual(await last(), { press: 'stop' })
      tell({ clip })
      await saving
      assert.equal(recordingKept(page), undefined)
    }
    assert.deepEqual(kept, cancelled || unplaced ? [] : [[place, clip]])
    assert.deepEqual(editor.commands, [{ recording: true }, { paused: true }])
    close()
  }
})

test('the last words follow a recording to the page that made it', async (t) => {
  const clip = { mimeType: 'audio/webm', data: 'voice' } as const
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'))
  const speech = { on: true, model: 'ready' }
  const page = 'http://localhost/board'
  const recorded = { clip, writing: true }

  const whole = await backgroundVoice('voice-ru', { speech })
  assert.equal(whole.record.write, true)
  const events = [
    { recording: true },
    { words: 'move' },
    recorded,
    { words: 'Move it' },
    { words: 'Move it.', done: true },
  ]
  for (const event of events) whole.tell(event)
  assert.deepEqual(whole.editor.commands, events)
  whole.close()

  // The page left before the last words, so nobody would see them.
  const left = await backgroundVoice('voice-ru', { speech, place: { page } })
  left.tell({ recording: true })
  left.editor.onDisconnect.fire()
  left.tell(recorded)
  await recordingKept(page)
  assert.deepEqual(left.kept, [[{ page }, clip]])
  assert.deepEqual(await left.last(), { drop: true })
  left.close()

  // The document has gone with the recording that it had.
  const lost = await backgroundVoice('voice-ru', { speech })
  for (const event of [{ recording: true }, recorded]) lost.tell(event)
  lost.close()
  assert.deepEqual(lost.editor.commands.at(-1), { unwritten: 'AbortError' })

  // Nobody writes without the wish or the model.
  for (const state of [{ ...speech, on: false }, { on: true, model: 'loading' }, undefined]) {
    const silent = await backgroundVoice('voice-ru', { speech: state })
    assert.equal(silent.record.write, false, JSON.stringify(state))
    silent.editor.onMessage.fire('cancel')
    silent.close()
  }
})

test('a text grows with the speech and stays with its recording until it is corrected', async (t) => {
  const first = { mimeType: 'audio/webm', data: 'first' } as const
  const second = { mimeType: 'audio/webm', data: 'second' } as const
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    Reflect.deleteProperty(globalThis, 'document')
  })
  let port = voicePort('', {})
  const connect = ({ name }: { name: string }) => (port = voicePort(name, {}))
  Object.assign(globalThis, {
    document: new EventTarget(),
    chrome: { runtime: { connect } },
  })
  const state: VoiceState = { recordings: [], spoken: {} }
  const words = spokenWords(() => (state.spoken = words.all))
  const voice = recording(state, words, () => {})

  const done = voice.start()
  assert.equal(port.name, 'voice-en')
  port.onMessage.fire({ recording: true })
  port.onMessage.fire({ words: 'move the' })
  assert.equal(state.heard, 'move the')
  voice.finish(false)
  port.onMessage.fire({ clip: first, writing: true })
  await done
  const key = clipKey(first)
  assert.deepEqual(state.spoken, { [key]: { text: 'move the', state: 'writing' } })
  // A draft keeps no half of a text: nobody would finish it.
  assert.equal(words.finished([first]), undefined)
  assert.deepEqual(words.unfinished([second, first]), [first])
  words.edit(key, 'too early')
  port.onMessage.fire({ words: 'Move the button' })
  assert.equal(state.spoken[key].text, 'Move the button')
  assert.equal(state.heard, undefined)
  port.onMessage.fire({ words: 'Move the button.', done: true })
  await settle()
  assert.deepEqual(state.spoken, { [key]: { text: 'Move the button.' } })
  assert.equal(port.commands.at(-1), 'disconnect')
  words.edit(key, ' Move this button. ')
  assert.deepEqual(words.of([second, first]), { [key]: 'Move this button.' })

  // A recording without a text is written down on demand, and a failure keeps what was read.
  words.write(second)
  assert.equal(port.name, 'words')
  assert.deepEqual(port.commands, [second])
  port.onMessage.fire({ words: 'And' })
  port.onMessage.fire({ unwritten: 'AbortError' })
  await settle()
  assert.deepEqual(state.spoken[clipKey(second)], { text: 'And', state: 'failed' })
  assert.deepEqual(words.unfinished([first, second]), [])

  // An empty text says in a draft that the recording has been read, so it is not read again.
  words.edit(clipKey(second), '')
  assert.deepEqual(words.finished([first, second]), { [key]: ' Move this button. ', [clipKey(second)]: '' })
  words.write(second)
  const { signal } = new AbortController()
  let waiting = true
  const settled = words.settled([second], signal).then(() => (waiting = false))
  await words.settled([first], signal)
  assert.equal(waiting, true, 'only the recordings of the note hold it back')
  await words.settled([second], AbortSignal.abort())
  port.onMessage.fire({ words: 'And back', done: true })
  await settled
  // Another note starts without the texts of this one, and a late one does not come back.
  words.write(second)
  const { onMessage } = port
  words.clear()
  onMessage.fire({ words: 'Late', done: true })
  await settle()
  assert.deepEqual(words.all, {})
})
