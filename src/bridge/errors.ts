type Problem =
  | 'notPaired'
  | 'nativeUnavailable'
  | 'serverError'
  | 'wrongKey'
  | 'tooLarge'
  | 'serverStarting'
  | 'pending'
  | 'outdated'
  | 'invalid'
  | 'deleted'
  | 'different'
  | 'originalTab'
  | 'badRequest'
  | 'requestFailed'

/** A refusal the person can fix gets its own message, the rest share one with the status. */
export function refused(status: number) {
  return new BridgeError(status === 401 ? 'wrongKey' : status === 413 ? 'tooLarge' : 'serverError', status)
}

// Let each tab translate failures in its own language, even after a worker restart.
export class BridgeError extends Error {
  key: Problem
  status?: number
  constructor(key: Problem, status?: number) {
    super(key)
    this.key = key
    this.status = status
  }
}
