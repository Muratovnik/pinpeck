/** What GigaAM hears: 64 mel bands of 20 ms of sound, every 10 ms. */
export const RATE = 16000
export const BANDS = 64
const SIZE = 320
const HOP = 160
const BINS = SIZE / 2 + 1

const mel = (hertz: number) => 2595 * Math.log10(1 + hertz / 700)
const hertz = (mel: number) => 700 * (10 ** (mel / 2595) - 1)

function tables() {
  const cos = new Float32Array(BINS * SIZE)
  const sin = new Float32Array(BINS * SIZE)
  for (let n = 0; n < SIZE; n++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / SIZE)
    for (let k = 0; k < BINS; k++) {
      const angle = (2 * Math.PI * k * n) / SIZE
      cos[k * SIZE + n] = Math.cos(angle) * window
      sin[k * SIZE + n] = Math.sin(angle) * window
    }
  }
  const edges = Array.from({ length: BANDS + 2 }, (_, i) => hertz((mel(RATE / 2) * i) / (BANDS + 1)))
  const bands = Array.from({ length: BANDS }, (_, band) => {
    const [low, middle, high] = edges.slice(band, band + 3)
    return Array.from({ length: BINS }, (_, k) => {
      const at = (RATE * k) / SIZE
      return [k, Math.min((at - low) / (middle - low), (high - at) / (high - middle))] as const
    }).filter(([, weight]) => weight > 0)
  })
  return { cos, sin, bands }
}
let made: ReturnType<typeof tables> | undefined

export const framesIn = (samples: number) => Math.max(0, Math.floor((samples - SIZE) / HOP) + 1)
/** The first sample that the frames after these ones still need. */
export const usedBy = (frames: number) => frames * HOP

/** The logarithm of the energy of every band, band by band. */
export function features(samples: Float32Array, frames = framesIn(samples.length)) {
  const { cos, sin, bands } = (made ??= tables())
  const out = new Float32Array(BANDS * frames)
  const power = new Float32Array(BINS)
  for (let frame = 0; frame < frames; frame++) {
    const from = frame * HOP
    for (let k = 0; k < BINS; k++) {
      let re = 0
      let im = 0
      for (let n = 0, at = k * SIZE; n < SIZE; n++, at++) {
        const sample = samples[from + n]
        re += sample * cos[at]
        im += sample * sin[at]
      }
      power[k] = re * re + im * im
    }
    for (const [band, weights] of bands.entries()) {
      let energy = 0
      for (const [k, weight] of weights) energy += weight * power[k]
      out[band * frames + frame] = Math.log(Math.min(1e9, Math.max(1e-9, energy)))
    }
  }
  return out
}
