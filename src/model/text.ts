/** Stands in place of what is left out. */
export const hidden = '…'

// Sites also write a number with the hyphens and dashes of Unicode, some of which keep it on one line.
const contact = /\S+@\S+|\b[a-z][\w+.-]*:\/\/\S+|\+?\d[\d\s().\u2010-\u2015\u2212-]{5,}\d|\d{5,}/gi
/** A text of the page without what can be about a person: contacts, links and codes. */
export function safeText(value: string) {
  return value
    .replace(contact, hidden)
    .replace(/\S+/g, (word) => (secret(word) ? hidden : word))
    .replace(/\s+/g, ' ')
    .trim()
}
/** What a person typed over a text of the page, without the parts of it that `safeText` hides. */
export function conceal(typed: string, original: string) {
  const parts = [
    ...(original.match(contact) ?? []),
    ...original.replace(contact, ' ').split(/\s+/).filter(secret),
  ]
  return parts
    .sort((a, b) => b.length - a.length)
    .reduce((result, part) => result.replaceAll(part, hidden), typed)
}

/** A word that looks like a code. Random strings mix cases with digits or run long without a separator. */
export function secret(part: string) {
  return (
    /[@=]|%40|\d{5}|[a-f\d]{12}|[a-z\d]{32}/i.test(part) ||
    /(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{16}/i.test(part) ||
    (/[\w-]{8}/.test(part) && /\d/.test(part) && /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(part))
  )
}
