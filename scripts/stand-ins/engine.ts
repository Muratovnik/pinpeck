import { modelFiles } from '#src/speech/files.ts'
import { RATE } from '#src/speech/features.ts'
import type { Engine } from '#src/speech/transcript.ts'

const numbers = ['один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять']
/** One number for every half a second. */
const count = (samples: number) => numbers.slice(0, Math.floor((2 * samples) / RATE)).join(' ')

/** Counts the length of the sound, live in lower case and then as a sentence. */
export async function loadEngine(): Promise<Engine> {
  await modelFiles().read('encoder')
  return {
    live() {
      let heard = 0
      return {
        async push(samples) {
          heard += samples.length
          return count(heard)
        },
      }
    },
    async whole(samples) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      return 'Счёт: ' + count(samples.length) + '.'
    },
  }
}
