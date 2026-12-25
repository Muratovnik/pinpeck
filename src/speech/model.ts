export type Part = 'description' | 'tokens' | 'frontend' | 'encoder' | 'decoder' | 'joint'
export type ModelFile = { name: string; bytes: number; sha256: string }

/**
 * GigaAM v4 by SberDevices, MIT, exported to ONNX with the script of its authors. The revision and
 * the checksums are fixed: a file that was replaced at the source is refused.
 */
export const source =
  'https://huggingface.co/vvpreo/gigaam-v4-onnx/resolve/040cd2304e7be4d531cae0c84298a6d5b9bda2bc/'
export const model: Record<Part, ModelFile> = {
  description: {
    name: 'v4_rnnt_dynamic.streaming.json',
    bytes: 6328,
    sha256: '879597716d08ec7ad2631a87e5c5e18fc265cfc7fb33c729cb32223e69cfb372',
  },
  tokens: {
    name: 'v4_rnnt_dynamic_e2e_tokenizer.model',
    bytes: 14686,
    sha256: 'f547bcb38e071694ef1ddb25d9d40c86b4ab88cd0b16ab9fd52f27dd52c48e39',
  },
  frontend: {
    name: 'v4_rnnt_dynamic_stream_frontend.onnx',
    bytes: 3228802,
    sha256: 'fc043bdf5b3e9e01174c7dca936da977944d5589a1c8a632ce9ffed2f8753f3e',
  },
  encoder: {
    name: 'v4_rnnt_dynamic_stream_step.int8.onnx',
    bytes: 240429374,
    sha256: '40bda5ffeb2e4e1860cf93b7d7b101e98259cf9f5d0975fe8df840317c582074',
  },
  decoder: {
    name: 'v4_rnnt_dynamic_e2e_decoder.onnx',
    bytes: 4599970,
    sha256: '27608bf79228f1c3c1e551f8417a9bb41523fad1575db75c8b72aeea25386cf3',
  },
  joint: {
    name: 'v4_rnnt_dynamic_e2e_joint.onnx',
    bytes: 2712938,
    sha256: '6fd1b95df2d2cdf8603c3a378b3668d73c449e004cea4e2abca375648de30c66',
  },
}
