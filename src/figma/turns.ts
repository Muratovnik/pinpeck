import { FigmaError } from '#src/figma/error.ts'

/** Run one task after another. A task that takes longer than `limit` is given up, and the next one starts. */
export function turns(limit: number) {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = last.then(async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new FigmaError('figmaFailed', 'It took too long')), limit)
      })
      try {
        return await Promise.race([task(), late])
      } finally {
        clearTimeout(timer)
      }
    })
    last = next.catch(() => {})
    return next
  }
}
