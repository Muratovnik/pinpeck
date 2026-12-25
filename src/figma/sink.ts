import { FigmaError } from '#src/figma/error.ts'

// The exporter can only write to the clipboard, which plain HTTP pages do not have.
// The build points its two clipboard globals here, so the page and Pinpeck keep theirs.
export class ClipboardItem {
  parts: Record<string, Promise<Blob>>
  constructor(parts: Record<string, Promise<Blob>>) {
    this.parts = parts
  }
}

let receive: ((item: ClipboardItem) => Promise<void>) | undefined
export const clipboard = {
  write: async ([item]: ClipboardItem[]) => receive?.(item),
}

/**
 * Take what `copy` writes. It has to begin writing before it returns: a copy that was given up can
 * still come to its end during a later one, and must not hand over what that one leaves out.
 */
export async function intercept(copy: () => Promise<void>) {
  let written = ''
  receive = async ({ parts }) => {
    written = await (await parts['text/html']).text()
  }
  let done
  try {
    done = copy()
  } finally {
    receive = undefined
  }
  await done
  if (!written) throw new FigmaError('figmaFormat')
  return written
}
