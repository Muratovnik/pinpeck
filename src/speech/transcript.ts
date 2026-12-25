import { RATE } from '#src/speech/features.ts'

export type Engine = {
  /** Writes down speech as it comes. Every call returns the whole text so far. */
  live(): { push(samples: Float32Array): Promise<string> }
  /** Writes down a finished passage, with fewer mistakes than `live`. */
  whole(samples: Float32Array): Promise<string>
}

/** The loudness is known for every tenth of a second. */
const FRAME = RATE / 10
/** A pause that ends a thought, in frames. */
const PAUSE = 7
/**
 * A longer passage is cut at the quietest place of its second half. The engine reads one passage at
 * a time: longer ones take gigabytes of memory and lose words.
 */
const LONGEST = 20 * RATE
const GAP = 3
/** No microphone is this quiet while a person speaks. */
const SILENCE = 0.003

const levelsOf = (samples: Float32Array) =>
  Array.from({ length: Math.floor(samples.length / FRAME) }, (_, frame) => {
    let sum = 0
    for (let i = frame * FRAME; i < (frame + 1) * FRAME; i++) sum += samples[i] * samples[i]
    return Math.sqrt(sum / FRAME)
  })
const spoken = (levels: number[]) => levels.some((level) => level > SILENCE)
/** The noise of a room is far below the voice. One click does not make the voice after it seem quiet. */
function noise(levels: number[]) {
  const loud = levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.9)] ?? 0
  return Math.max(SILENCE, loud * 0.15)
}
function quietest(levels: number[]) {
  const last = LONGEST / FRAME
  let best = last
  let least = Infinity
  for (let frame = last / 2; frame + GAP <= last; frame++) {
    const sum = levels.slice(frame, frame + GAP).reduce((a, b) => a + b, 0)
    if (sum < least) [least, best] = [sum, frame + 1]
  }
  return best
}

/**
 * The text of one recording. While it is being made, `live` shows the words at once, and every pause
 * replaces them by a better reading of the same passage. Calls must not overlap.
 */
export function transcript(
  engine: Engine,
  { live = false, show, now = () => performance.now() }: Options = {},
): Transcript {
  const passages: string[] = []
  /** The sound after the finished passages. */
  let samples = new Float32Array(0)
  let levels: number[] = []
  /** The reading of the first `length` samples of it, and the live words after them. */
  let read = { text: '', length: 0 }
  let listener: ReturnType<Engine['live']> | undefined
  let words = ''
  let fed = 0
  let rest = 0
  let slow = false
  let shown = ''

  const text = () => [...passages, read.text, words].filter(Boolean).join(' ')
  function update() {
    const next = text()
    if (next !== shown) show?.(next)
    shown = next
  }
  function readUpTo(text: string, length: number) {
    read = { text, length }
    listener = undefined
    words = ''
    fed = length
  }
  async function refine() {
    const started = now()
    readUpTo(await engine.whole(samples), samples.length)
    // A slow computer reads less often and keeps up with the speech.
    rest = now() + 4 * (now() - started)
  }
  async function finishPassage() {
    const end = quietest(levels) * FRAME
    const passage = samples.subarray(0, end)
    if (spoken(levels.slice(0, end / FRAME))) passages.push(await engine.whole(passage))
    samples = samples.slice(end)
    levels = levelsOf(samples)
    readUpTo('', 0)
    if (live && samples.length < LONGEST && spoken(levels)) await refine()
  }
  const unread = () => levels.slice(Math.floor(read.length / FRAME))
  return {
    async push(more) {
      const all = new Float32Array(samples.length + more.length)
      all.set(samples)
      all.set(more, samples.length)
      samples = all
      levels = levelsOf(samples)
      while (samples.length >= LONGEST) await finishPassage()
      const next = unread()
      const quiet = noise(levels)
      if (live && next.some((level) => level > quiet)) {
        if (next.length > PAUSE && next.slice(-PAUSE).every((level) => level < quiet)) {
          if (now() >= rest) await refine()
        } else if (!slow) {
          const started = now()
          const sound = samples.subarray(fed)
          fed = samples.length
          listener ??= engine.live()
          words = await listener.push(sound)
          // Words that come later than the speech are of no use. The pauses still bring the text.
          if (sound.length > RATE && now() - started > (700 * sound.length) / RATE) slow = true
        }
      }
      update()
    },
    async end() {
      // The last words can be as quiet as the noise.
      if (spoken(unread())) await refine()
      else words = ''
      update()
      return text()
    },
  }
}
type Options = { live?: boolean; show?: (text: string) => void; now?: () => number }
export type Transcript = { push(samples: Float32Array): Promise<void>; end(): Promise<string> }
