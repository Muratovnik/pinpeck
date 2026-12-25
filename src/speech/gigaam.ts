import type { InferenceSession, Tensor, TypedTensor } from 'onnxruntime-web/wasm'
import { BANDS, features, framesIn, usedBy } from '#src/speech/features.ts'
import type { Part } from '#src/speech/model.ts'
import type { Engine } from '#src/speech/transcript.ts'

type Runtime = {
  InferenceSession: {
    create(model: Uint8Array, options: InferenceSession.SessionOptions): Promise<InferenceSession>
  }
  Tensor: typeof Tensor
}
type Shape = { shape: number[] }
type Description = { states: Shape[]; frontend: { states: Shape[] } }

const BLANK = 1024
/** The encoder makes one frame of four, so it hears 40 ms at a time. */
const SUBSAMPLING = 4
const ENCODED = 768
const PREDICTED = 320
/** Encoder frames in one step of live recognition: 640 ms. */
const STEP = 16
/** The encoder reads a finished passage as a whole. */
const WHOLE = -1
/** More tokens in 40 ms are a loop, not speech. */
const LONGEST = 10

/** The pieces of a SentencePiece model, in the order of their numbers. */
export function pieces(model: Uint8Array) {
  const text = new TextDecoder()
  const found: string[] = []
  read(model, (field, piece) => {
    if (field === 1) read(piece, (inner, value) => inner === 1 && found.push(text.decode(value)))
  })
  return found
}
/** The length-delimited fields of a protocol buffer message. The others are stepped over. */
function read(bytes: Uint8Array, take: (field: number, value: Uint8Array) => void) {
  let at = 0
  function varint() {
    let value = 0
    for (let shift = 1; ; shift *= 128) {
      const byte = bytes[at++]
      value += (byte & 127) * shift
      if (byte < 128) return value
    }
  }
  while (at < bytes.length) {
    const tag = varint()
    const kind = tag & 7
    if (kind === 0) varint()
    else if (kind === 1) at += 8
    else if (kind === 5) at += 4
    else if (kind === 2) {
      const length = varint()
      take(tag >>> 3, bytes.subarray(at, at + length))
      at += length
    } else throw Error('Not a SentencePiece model')
  }
}

function joined(a: Float32Array, b: Float32Array) {
  const all = new Float32Array(a.length + b.length)
  all.set(a)
  all.set(b, a.length)
  return all
}

/** GigaAM v4, the transducer that writes numbers and punctuation. It knows Russian and English. */
export async function gigaam(
  { InferenceSession, Tensor }: Runtime,
  files: (part: Part) => Promise<Uint8Array>,
  options: InferenceSession.SessionOptions = {},
): Promise<Engine> {
  const { states, frontend }: Description = JSON.parse(new TextDecoder().decode(await files('description')))
  const words = pieces(await files('tokens'))
  // One after another: the files of the encoder alone take 240 MB.
  const sessions = {} as Record<'frontend' | 'encoder' | 'decoder' | 'joint', InferenceSession>
  for (const part of ['frontend', 'encoder', 'decoder', 'joint'] as const)
    sessions[part] = await InferenceSession.create(await files(part), options)

  const whole = (value: number) => new Tensor('int64', BigInt64Array.of(BigInt(value)), [1])
  const real = (data: Float32Array, dims: number[]) => new Tensor('float32', data, dims)
  const empty = (shapes: Shape[]): Tensor[] =>
    shapes.map(({ shape }) => real(new Float32Array(shape.reduce((a, b) => a * b, 1)), shape))
  const named = (name: string, tensors: Tensor[]) =>
    Object.fromEntries(tensors.map((tensor, i) => [name + i, tensor]))

  function listen(context: typeof STEP | typeof WHOLE) {
    const size = context * SUBSAMPLING
    const tokens: number[] = []
    let samples = new Float32Array(0)
    let heard = { frames: 0, data: new Float32Array(0) }
    let front = empty(frontend.states)
    let caches = empty(states)
    let position = 0
    let valid = 0
    let before = empty([{ shape: [1, 1, PREDICTED] }, { shape: [1, 1, PREDICTED] }])
    let expected: { state: Tensor[]; output: Tensor } | undefined

    async function predict(token: number) {
      const [hi, ci] = before
      const { dec, ho, co } = await sessions.decoder.run({
        x: new Tensor('int64', BigInt64Array.of(BigInt(token)), [1, 1]),
        hi,
        ci,
      })
      return { state: [ho, co], output: real(dec.data as Float32Array, [1, PREDICTED, 1]) }
    }
    async function write({ data, dims }: TypedTensor<'float32'>, frames: number) {
      const width = dims[2]
      expected ??= await predict(BLANK)
      for (let frame = 0; frame < frames; frame++) {
        const column = Float32Array.from({ length: ENCODED }, (_, i) => data[i * width + frame])
        const enc = real(column, [1, ENCODED, 1])
        for (let i = 0; i < LONGEST; i++) {
          const { joint } = await sessions.joint.run({ enc, dec: expected.output })
          const scores = joint.data as Float32Array
          let best = 0
          for (let token = 1; token < scores.length; token++) if (scores[token] > scores[best]) best = token
          if (best === BLANK) break
          tokens.push(best)
          before = expected.state
          expected = await predict(best)
        }
      }
    }
    /** Encodes the first `count` frames, with silence after them up to `length`. */
    async function step(count: number, length: number) {
      const input = new Float32Array(BANDS * length)
      const frames = heard.frames - count
      const rest = new Float32Array(BANDS * frames)
      for (let band = 0; band < BANDS; band++) {
        const row = heard.data.subarray(band * heard.frames, (band + 1) * heard.frames)
        input.set(row.subarray(0, count), band * length)
        rest.set(row.subarray(count), band * frames)
      }
      heard = { frames, data: rest }
      const first = await sessions.frontend.run({
        features: real(input, [1, BANDS, length]),
        feature_lengths: whole(count),
        ...named('front_', front),
      })
      front = front.map((_, i) => first['next_front_' + i])
      const { encoded, encoded_lengths, next_position, next_cache_valid, ...next } =
        await sessions.encoder.run({
          features: first.pre_encoded,
          feature_lengths: first.encoded_lengths,
          context_frames: whole(context),
          position: whole(position),
          cache_valid: whole(valid),
          ...named('cache_', caches),
        })
      caches = caches.map((_, i) => next['next_cache_' + i])
      position = Number(next_position.data[0])
      valid = Number(next_cache_valid.data[0])
      await write(encoded as TypedTensor<'float32'>, Number(encoded_lengths.data[0]))
    }
    return {
      async push(more: Float32Array) {
        samples = joined(samples, more)
        const count = framesIn(samples.length)
        if (count) {
          const next = features(samples, count)
          samples = samples.slice(usedBy(count))
          const frames = heard.frames + count
          const data = new Float32Array(BANDS * frames)
          for (let band = 0; band < BANDS; band++) {
            data.set(heard.data.subarray(band * heard.frames, (band + 1) * heard.frames), band * frames)
            data.set(next.subarray(band * count, (band + 1) * count), band * frames + heard.frames)
          }
          heard = { frames, data }
        }
        if (context === WHOLE) {
          if (heard.frames) await step(heard.frames, Math.ceil(heard.frames / SUBSAMPLING) * SUBSAMPLING)
        } else while (heard.frames >= size) await step(size, size)
        return tokens
          .map((token) => words[token])
          .join('')
          .replaceAll('\u2581', ' ')
          .trim()
      },
    }
  }
  return { live: () => listen(STEP), whole: (samples) => listen(WHOLE).push(samples) }
}
