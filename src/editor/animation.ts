import { t } from '#src/locale/index.ts'
import { MAX_MOMENTS } from '#src/model/moments.ts'
import { CaptureError } from '#src/editor/capture.ts'

function track(animation: Animation) {
  const { currentTime, playbackRate, playState, effect, timeline } = animation
  if (
    timeline !== document.timeline ||
    typeof currentTime !== 'number' ||
    !effect ||
    !playbackRate ||
    (playState !== 'running' && playState !== 'paused')
  )
    return []
  const { duration, delay, endTime } = effect.getComputedTiming()
  if (typeof duration !== 'number' || !duration || typeof endTime !== 'number') return []
  const length = Math.min(endTime, Math.max(0, delay ?? 0) + duration)
  if (!Number.isFinite(length) || length <= 0) return []
  return [{ animation, currentTime, playbackRate, length }]
}

export async function sampleAnimations(
  animations: Animation[],
  signal: AbortSignal,
  capture: (ms: number, index: number) => Promise<void>,
) {
  signal.throwIfAborted()
  const tracks = animations.flatMap(track)
  if (!tracks.length) throw new CaptureError(t('editor.noAnimations'))
  const span = tracks.reduce(
    (longest, { length, playbackRate }) => Math.max(longest, length / Math.abs(playbackRate)),
    0,
  )
  const count = MAX_MOMENTS - 1
  const restore = () => {
    signal.removeEventListener('abort', restore)
    for (const { animation, currentTime, playbackRate } of tracks) {
      if (animation.playState !== 'idle') animation.currentTime = currentTime
      animation.playbackRate = playbackRate
    }
  }
  signal.addEventListener('abort', restore, { once: true })
  try {
    for (const { animation } of tracks) animation.playbackRate = 0
    for (let i = 0; i < count; i++) {
      const ms = (span * i) / count
      for (const { animation, playbackRate, length } of tracks) {
        if (animation.playState === 'idle') throw new CaptureError(t('app.captureChanged'))
        animation.currentTime = playbackRate > 0 ? ms * playbackRate : Math.max(0, length + ms * playbackRate)
      }
      await capture(ms, i)
      signal.throwIfAborted()
    }
  } finally {
    if (!signal.aborted) restore()
  }
}
