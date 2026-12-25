export const editorPort = 'pinpeck-editor'
export const MAX_BODY = 32 * 1024 * 1024

export interface NativeRequest {
  id: number
  method: 'GET' | 'PUT' | 'DELETE'
  path: string
  ifMatch?: string
  body?: string
}

export interface NativeReply {
  id: number
  status: number
  chunk: string
  done: boolean
}
