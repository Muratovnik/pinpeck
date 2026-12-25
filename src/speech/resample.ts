/** Sound at 48 kHz, which the recorder has, turned into the 16 kHz that the model hears. */
const FACTOR = 3
const TAPS = 63
/** Half of the new rate, less the slope of the filter. */
const CUTOFF = 7200 / 48000

const taps = Float32Array.from({ length: TAPS }, (_, i) => {
  const x = i - (TAPS - 1) / 2
  const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1))
  return window * (x ? Math.sin(2 * Math.PI * CUTOFF * x) / (Math.PI * x) : 2 * CUTOFF)
})
const gain = taps.reduce((sum, tap) => sum + tap, 0)

/** Without the filter, sounds above 8 kHz would come back as noise among those of speech. */
export function downsampler() {
  let before = new Float32Array(TAPS - 1)
  return (samples: Float32Array) => {
    const all = new Float32Array(before.length + samples.length)
    all.set(before)
    all.set(samples, before.length)
    const count = Math.floor((all.length - TAPS + 1 + FACTOR - 1) / FACTOR)
    const out = new Float32Array(Math.max(0, count))
    for (let i = 0; i < out.length; i++) {
      let sum = 0
      for (let tap = 0; tap < TAPS; tap++) sum += taps[tap] * all[i * FACTOR + tap]
      out[i] = sum / gain
    }
    before = all.slice(out.length * FACTOR)
    return out
  }
}
