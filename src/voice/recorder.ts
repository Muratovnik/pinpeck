import {
  type AudioSample,
  BufferTarget,
  MediaStreamAudioTrackSource,
  Output,
  Quality,
  WebMOutputFormat,
} from 'mediabunny'
import { MAX_AUDIO_BYTES, audioType } from '#src/model/audio.ts'
import { openMicrophone, VOICE_SECONDS, type VoiceEvent } from '#src/voice/protocol.ts'

type Options = {
  deviceId?: string
  tell(event: VoiceEvent | 'prompt'): void
  /** Takes the recorded sound as it comes, 48,000 samples a second without the pauses. */
  hear?: (samples: Float32Array) => void
}

/** One recording. It ends with a clip or an error, and `dispose` ends it without a word. */
export function recorder({ deviceId, tell, hear }: Options) {
  let stream: MediaStream | undefined
  let source: MediaStreamAudioTrackSource | undefined
  let output: Output | undefined
  let timer: number | undefined
  // The limit counts speech, so a pause stops this clock as well.
  let left = VOICE_SECONDS * 1000
  let since = 0
  let closed = false
  // A file stopped before the first packet has no sound and cannot be played.
  let heard = false
  const target = new BufferTarget()

  function release() {
    window.clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
  }
  function dispose() {
    closed = true
    release()
    if (output?.state === 'started') void output.cancel()
  }
  function end(event: VoiceEvent) {
    if (closed) return
    dispose()
    tell(event)
  }
  const fail = (error: unknown) => end({ error: error instanceof Error ? error.name : 'AbortError' })

  async function check() {
    const { state } = await navigator.permissions.query({ name: 'microphone' })
    if (closed) return
    if (state === 'prompt') return tell('prompt')
    if (state === 'denied') throw new DOMException('', 'NotAllowedError')
    await record()
  }
  function stop(lost = false) {
    if (closed || output?.state !== 'started') return
    window.clearTimeout(timer)
    void output
      .finalize()
      .then(() => {
        release()
        if (closed) return
        const bytes = target.buffer
        if (!bytes || !heard) throw new DOMException('', 'EncodingError')
        if (bytes.byteLength > MAX_AUDIO_BYTES) throw new DOMException('', 'QuotaExceededError')
        const mimeType = audioType(new Uint8Array(bytes))
        if (mimeType !== 'audio/webm') throw new DOMException('', 'EncodingError')
        const reader = new FileReader()
        reader.onerror = () => fail(reader.error)
        reader.onload = () => end({ clip: { mimeType, data: String(reader.result).split(',')[1] }, lost })
        reader.readAsDataURL(new Blob([bytes]))
      })
      .catch(fail)
  }
  function run() {
    since = performance.now()
    timer = window.setTimeout(() => stop(), left)
  }
  function pause(value: boolean) {
    if (closed || output?.state !== 'started' || !source || source.paused === value) return
    if (value) {
      source.pause()
      window.clearTimeout(timer)
      left -= performance.now() - since
    } else {
      source.resume()
      run()
    }
    tell({ paused: value })
  }
  function listen(sample: AudioSample) {
    const samples = new Float32Array(sample.numberOfFrames)
    sample.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
    hear?.(samples)
    return sample
  }
  async function record() {
    stream = await openMicrophone(deviceId)
    if (closed) return release()
    const track = stream.getAudioTracks()[0]
    // Keep what was said before the microphone was unplugged.
    track.onended = () =>
      output?.state === 'started' ? stop(true) : fail(new DOMException('', 'NotReadableError'))
    const { channelCount, sampleRate } = track.getSettings()
    const other = channelCount !== 1 || sampleRate !== 48000
    source = new MediaStreamAudioTrackSource(track, {
      codec: 'opus',
      quality: new Quality({ bitrate: 32000, bitrateMode: 'constant' }),
      transform:
        other || hear
          ? { ...(other && { numberOfChannels: 1, sampleRate: 48000 }), ...(hear && { process: listen }) }
          : undefined,
      onEncodedPacket: () => (heard = true),
    })
    void source.errorPromise.catch(fail)
    output = new Output({ format: new WebMOutputFormat(), target })
    output.addAudioTrack(source)
    await output.start()
    if (closed) return
    run()
    tell({ recording: true })
  }
  void check().catch(fail)
  return {
    /** After the user has granted access in a window. */
    start: () => void record().catch(fail),
    stop: () => stop(),
    pause,
    dispose,
  }
}
