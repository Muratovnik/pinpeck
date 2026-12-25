export type FigmaProblem = 'figmaEmpty' | 'figmaFormat' | 'figmaFailed'

export class FigmaError extends Error {
  key: FigmaProblem
  constructor(key: FigmaProblem, cause?: unknown) {
    super(key, { cause })
    this.key = key
  }
}
