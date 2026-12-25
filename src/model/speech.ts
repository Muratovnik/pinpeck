/** Whether recordings are written down, and the model for that. It stands in the storage of the extension. */
export type Speech = {
  on: boolean
  /** Absent when it is not on this computer. */
  model?: 'loading' | 'ready' | 'failed'
  /** Bytes that have arrived, while it is loading. */
  done?: number
}
export type SpeechAction = 'on' | 'off' | 'retry' | 'remove'

export const MODEL_MEGABYTES = 251

export async function speechState(): Promise<Speech> {
  const { speech } = await chrome.storage.local.get<{ speech?: Speech }>('speech')
  return speech ?? { on: false }
}
export const writes = ({ on, model }: Speech) => on && model === 'ready'
