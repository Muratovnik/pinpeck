import * as ort from 'onnxruntime-web/wasm'
import { modelFiles } from '#src/speech/files.ts'
import { gigaam } from '#src/speech/gigaam.ts'

/** Takes several seconds, most of them for the encoder. */
export function loadEngine() {
  const runtime = (kind: string) => new URL('ort-wasm-simd-threaded.' + kind, self.location.href).href
  ort.env.wasm.wasmPaths = { mjs: runtime('mjs'), wasm: runtime('wasm') }
  // More threads leave less for the page and gain nothing.
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, Math.max(1, Math.floor(navigator.hardwareConcurrency / 2)))
    : 1
  return gigaam(ort, modelFiles().read)
}
