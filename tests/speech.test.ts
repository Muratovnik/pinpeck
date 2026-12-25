import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import type { AudioClip } from '#src/model/audio.ts'
import { clipKey, clipsOf, textsOf, wordsOf } from '#src/model/words.ts'
import { BANDS, features, RATE } from '#src/speech/features.ts'
import { modelFiles } from '#src/speech/files.ts'
import type { ModelFile, Part } from '#src/speech/model.ts'
import { downsampler } from '#src/speech/resample.ts'
import { transcript, type Engine } from '#src/speech/transcript.ts'

const sound = (seconds: number, level: number) => new Float32Array(Math.round(seconds * RATE)).fill(level)
const speech = (seconds: number) => sound(seconds, 0.2)
/** The noise of a room, which is not silence. */
const pause = (seconds: number) => sound(seconds, 0.01)
const tone = (hertz: number, rate: number, seconds: number) =>
  Float32Array.from({ length: rate * seconds }, (_, i) => Math.sin((2 * Math.PI * hertz * i) / rate))
const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)

/** Names every passage by the length of the speech in it. `spent` is what a reading takes. */
function engine(spent = { live: 0, whole: 0 }) {
  const read: number[] = []
  let clock = 0
  const heard = (samples: Float32Array) => samples.filter((sample) => sample > 0.1).length / RATE
  const fake: Engine = {
    live() {
      let seconds = 0
      return {
        async push(samples) {
          clock += spent.live
          seconds += heard(samples)
          return seconds ? `live ${seconds}` : ''
        },
      }
    },
    async whole(samples) {
      clock += spent.whole
      read.push(samples.length / RATE)
      return `${heard(samples)} s.`
    },
  }
  return { fake, read, now: () => clock }
}

test('words come at once, and a pause replaces them by a better reading', async () => {
  const { fake, read, now } = engine()
  const shown: string[] = []
  const text = transcript(fake, { live: true, show: (words) => shown.push(words), now })
  await text.push(pause(1))
  assert.deepEqual(shown, [], 'noise has no words')
  await text.push(speech(1))
  await text.push(speech(1))
  await text.push(pause(0.5))
  assert.deepEqual(shown, ['live 1', 'live 2'])
  assert.deepEqual(read, [], 'a short stop is not the end of a thought')
  await text.push(pause(0.5))
  assert.equal(shown.at(-1), '2 s.')
  await text.push(pause(5))
  assert.equal(read.length, 1, 'silence is not read again and again')
  await text.push(speech(1))
  assert.equal(shown.at(-1), '2 s. live 1')
  assert.equal(await text.end(), '3 s.')
  assert.equal(shown.at(-1), '3 s.')
})

test('a long recording is read in passages that are cut where the user stops', async () => {
  const parts = [speech(14), pause(0.4), speech(12), pause(0.4), speech(12)]
  const all = Float32Array.from(parts.flatMap((part) => [...part]))
  for (const live of [true, false]) {
    const { fake, read, now } = engine()
    const text = transcript(fake, { live, now })
    if (live) for (let at = 0; at < all.length; at += 5000) await text.push(all.slice(at, at + 5000))
    else await text.push(all)
    assert.equal(await text.end(), '14 s. 12 s. 12 s.', live ? 'live' : 'whole')
    assert.ok(Math.max(...read) < 20)
  }
  // Without a stop it is cut all the same: longer passages take gigabytes. So much sound waits for
  // a model that is still loading.
  for (const live of [true, false]) {
    const { fake, read } = engine()
    const text = transcript(fake, { live })
    await text.push(speech(90))
    const seconds = (await text.end()).match(/[\d.]+(?= s)/g)!.map(Number)
    assert.equal(Math.round(seconds.reduce((a, b) => a + b)), 90)
    assert.ok(read.length >= 5 && read.length < 12 && Math.max(...read) <= 20)
  }
})

test('a recording without speech has no text', async () => {
  const { fake, read } = engine()
  for (const live of [true, false]) {
    const text = transcript(fake, { live })
    await text.push(sound(30, 0.001))
    assert.equal(await text.end(), '')
  }
  assert.deepEqual(read, [])
})

test('a slow computer leaves out the live words and reads less often', async () => {
  const { fake, read, now } = engine({ live: 5000, whole: 3000 })
  const shown: string[] = []
  const text = transcript(fake, { live: true, show: (words) => shown.push(words), now })
  await text.push(speech(2))
  await text.push(speech(2))
  assert.deepEqual(shown, ['live 2'])
  await text.push(pause(1))
  assert.equal(shown.at(-1), '4 s.')
  await text.push(speech(1))
  await text.push(pause(1))
  assert.equal(read.length, 1)
  assert.equal(await text.end(), '5 s.')
})

test('the sound of the recorder becomes that of the model without false tones', () => {
  const convert = (samples: Float32Array, size: number) => {
    const next = downsampler()
    const parts = []
    for (let at = 0; at < samples.length; at += size) parts.push(...next(samples.slice(at, at + size)))
    return Float32Array.from(parts)
  }
  const voice = tone(1000, 48000, 1)
  const whole = convert(voice, voice.length)
  assert.ok(Math.abs(whole.length - RATE) < 30)
  assert.ok(Math.abs(loudness(whole.slice(100)) - loudness(voice)) < 0.01)
  // The recorder gives portions of any length.
  assert.deepEqual(convert(voice, 961), whole)
  // 10 kHz would come back as 6 kHz.
  assert.ok(loudness(convert(tone(10000, 48000, 1), 960).slice(100)) < 0.005)
})

test('a tone is loudest in the band that has its frequency in the middle', () => {
  const frames = 99
  for (const [hertz, band] of [
    [250, 7],
    [1000, 22],
    [4000, 48],
  ]) {
    const energy = features(tone(hertz, RATE, 1))
    assert.equal(energy.length, BANDS * frames)
    const middle = Array.from({ length: BANDS }, (_, i) => energy[i * frames + 50])
    assert.equal(middle.indexOf(Math.max(...middle)), band, hertz + ' Hz')
  }
})

test('the files of the model stay only as they were checked', async (t) => {
  const kept = new Map<string, Response>()
  const cache = {
    match: async (url: string) => kept.get(url)?.clone(),
    put: async (url: string, response: Response) => void kept.set(url, response),
  }
  t.after(() => Reflect.deleteProperty(globalThis, 'caches'))
  Object.assign(globalThis, { caches: { open: async () => cache, delete: async () => kept.clear() } })
  const parts: Part[] = ['description', 'tokens', 'frontend', 'encoder', 'decoder', 'joint']
  const entries = parts.map((name): [Part, ModelFile] => {
    const sha256 = createHash('sha256').update(name).digest('hex')
    return [name, { name, bytes: name.length, sha256 }]
  })
  const served = new Map<string, string>(parts.map((name) => ['https://model.example/' + name, name]))
  const network = t.mock.method(globalThis, 'fetch', async (url: string) => {
    const body = served.get(url)
    return new Response(body, { status: body === undefined ? 404 : 200 })
  })
  const files = modelFiles(Object.fromEntries(entries) as Record<Part, ModelFile>, 'https://model.example/')
  const { signal } = new AbortController()
  const encoder = 'https://model.example/encoder'

  await assert.rejects(files.read('encoder'), { name: 'NotFoundError' })
  assert.equal(network.mock.callCount(), 0, 'nothing is downloaded without a request')
  for (const [body, name] of [
    ['ENCODER', 'DataError'],
    ['encoder and more', 'DataError'],
    ['enc', 'DataError'],
    [undefined, 'NetworkError'],
  ] as const) {
    if (body === undefined) served.delete(encoder)
    else served.set(encoder, body)
    await assert.rejects(
      files.fetch(() => {}, signal),
      { name },
      body,
    )
    assert.equal(kept.has(encoder), false)
  }
  const before = network.mock.callCount()
  served.set(encoder, 'encoder')
  const steps: number[] = []
  await files.fetch((bytes) => steps.push(bytes), signal)
  assert.equal(network.mock.callCount() - before, 3, 'the first three files had arrived')
  assert.equal(steps.at(-1), files.bytes)
  assert.deepEqual(
    steps,
    steps.toSorted((a, b) => a - b),
  )
  assert.equal(kept.size, parts.length)
  assert.equal(new TextDecoder().decode(await files.read('encoder')), 'encoder')
  await files.remove()
  assert.equal(kept.size, 0)
})

test('a text belongs to the sound, wherever the recording stands', () => {
  const clip = (data: string): AudioClip => ({ mimeType: 'audio/webm', data })
  const [a, b, c, d] = ['one', 'two', 'three', 'four'].map(clip)
  const pins = (...recordings: AudioClip[]) => ({ markup: { pins: recordings.map((audio) => ({ audio })) } })
  const note = { audio: a, moreAudio: [b], ...pins(c), moments: [pins(d)] }
  assert.deepEqual(clipsOf(note), [a, b, c, d])
  assert.equal(new Set(clipsOf(note).map(clipKey)).size, 4)
  // The panel gets copies of the recordings.
  assert.equal(clipKey(structuredClone(a)), clipKey(a))
  const words = { [clipKey(b)]: 'Second', [clipKey(d)]: 'Fourth' }
  assert.deepEqual(textsOf([a, b], words), ['', 'Second'])
  assert.deepEqual(wordsOf([b, a], words), { [clipKey(b)]: 'Second' })
  assert.equal(wordsOf([a, c], words), undefined)
})
