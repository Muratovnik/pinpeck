import type { AudioClip } from '#src/model/audio.ts'
import { modelFiles } from '#src/speech/files.ts'
import { downsampler } from '#src/speech/resample.ts'
import { RATE } from '#src/speech/features.ts'
import { writer } from '#src/speech/writer.ts'
import type { HostCommand, HostEvent, WordsEvent } from '#src/voice/protocol.ts'
import { recorder } from '#src/voice/recorder.ts'

/**
 * The offscreen document. It records, writes recordings down and downloads the model for that. The
 * background worker opens it and closes it when it says that it is idle.
 */
const port = chrome.runtime.connect({ name: 'voice-host' })
const tell = (event: HostEvent) => port.postMessage(event)
setInterval(() => tell('alive'), 20_000)
port.onDisconnect.addListener(() => window.close())

type Recording = ReturnType<typeof recorder>
const recordings = new Map<string, Recording>()
const texts = new Map<string, { drop(): void }>()
const files = modelFiles()
let fetching: AbortController | undefined

const written = writer(idle, (failed) => tell({ model: { failed } }))
function idle() {
  if (!recordings.size && !texts.size && !fetching && !written.busy) tell('idle')
}

function write(id: string, live: boolean) {
  const said = (event: WordsEvent) => tell({ id, event })
  const end = (event: WordsEvent) => {
    texts.delete(id)
    said(event)
    idle()
  }
  const text = written.open(id, live, {
    text: (words) => said({ words }),
    done: (words) => end({ words, done: true }),
    failed: (unwritten) => end({ unwritten }),
  })
  texts.set(id, text)
  return text
}

function record(id: string, { deviceId, write: writes }: { deviceId?: string; write: boolean }) {
  const text = writes ? write(id, true) : undefined
  const convert = downsampler()
  const recording = recorder({
    deviceId,
    hear: text && ((samples) => text.push(convert(samples))),
    tell(event) {
      if (event === 'prompt') return tell({ id, event })
      const last = 'clip' in event || 'error' in event
      if (last) recordings.delete(id)
      // The model can have failed meanwhile.
      const writing = 'clip' in event && texts.has(id)
      tell({ id, event: writing ? { ...event, writing } : event })
      if (writing) text?.end()
      else if (last) {
        text?.drop()
        texts.delete(id)
        idle()
      }
    },
  })
  recordings.set(id, recording)
}

/** One reading of the model takes about as much. */
const PIECE = 20 * RATE
/** Recordings are decoded at the rate of the model, whatever they were made with. */
async function read(id: string, { data }: AudioClip) {
  const text = write(id, false)
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  try {
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer)
    const mono = new Float32Array(sound.length)
    for (let channel = 0; channel < sound.numberOfChannels; channel++) {
      const samples = sound.getChannelData(channel)
      for (let i = 0; i < mono.length; i++) mono[i] += samples[i] / sound.numberOfChannels
    }
    for (let at = 0; at < mono.length; at += PIECE) text.push(mono.subarray(at, at + PIECE))
    text.end()
  } catch (error) {
    text.drop()
    texts.delete(id)
    tell({ id, event: { unwritten: error instanceof Error ? error.name : 'EncodingError' } })
    idle()
  }
}

async function fetchModel() {
  if (fetching && !fetching.signal.aborted) return
  const own = (fetching = new AbortController())
  const total = files.bytes
  let shown = 0
  try {
    await files.fetch((done) => {
      if (performance.now() - shown < 500) return
      shown = performance.now()
      tell({ model: { done, total } })
    }, own.signal)
    tell({ model: { ready: true } })
  } catch (error) {
    if (!own.signal.aborted) tell({ model: { failed: error instanceof Error ? error.name : 'NetworkError' } })
  } finally {
    if (fetching === own) fetching = undefined
    idle()
  }
}
async function removeModel() {
  fetching?.abort()
  written.close()
  await files.remove()
  idle()
}

function obey(command: HostCommand) {
  if ('model' in command) return void (command.model === 'fetch' ? fetchModel() : removeModel())
  const { id } = command
  if ('record' in command) return record(id, command.record)
  if ('write' in command) return void read(id, command.write)
  const recording = recordings.get(id)
  if ('press' in command) {
    if (command.press === 'start') recording?.start()
    else if (command.press === 'stop') recording?.stop()
    else recording?.pause(command.press === 'pause')
    return
  }
  recording?.dispose()
  recordings.delete(id)
  texts.get(id)?.drop()
  texts.delete(id)
  idle()
}
port.onMessage.addListener(obey)
