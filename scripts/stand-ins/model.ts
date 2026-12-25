import type { ModelFile, Part } from '#src/speech/model.ts'

declare const __PINPECK_MODEL__: number

/** A model of a few bytes, which the scenarios serve themselves: every file holds this word. */
const file = (name: Part): ModelFile => ({
  name,
  bytes: 7,
  sha256: '5830ae5a73811b5942d98bf45de0086d27f81d4075ca91d7a1b92e3e673427fd',
})
export const source = 'http://127.0.0.1:' + __PINPECK_MODEL__ + '/'
export const model: Record<Part, ModelFile> = {
  description: file('description'),
  tokens: file('tokens'),
  frontend: file('frontend'),
  encoder: file('encoder'),
  decoder: file('decoder'),
  joint: file('joint'),
}
