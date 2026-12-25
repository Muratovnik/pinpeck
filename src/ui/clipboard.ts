export type Clip = { text: string; html?: string }

function copyEvent({ text, html }: Clip) {
  let written = false
  const fill = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData?.setData('text/plain', text)
    if (html) event.clipboardData?.setData('text/html', html)
    written = !!event.clipboardData
  }
  window.addEventListener('copy', fill, true)
  try {
    return document.execCommand('copy') && written
  } finally {
    window.removeEventListener('copy', fill, true)
  }
}

// Plain HTTP pages have no async clipboard, and a permissions policy can block it
// elsewhere. The copy event still works while the user's click is active.
export async function writeClipboard(clip: Clip) {
  try {
    if (clip.html === undefined) await navigator.clipboard.writeText(clip.text)
    else
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': clip.text, 'text/html': clip.html }),
      ])
    return true
  } catch {
    return copyEvent(clip)
  }
}
