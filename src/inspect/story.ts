import { t } from '#src/locale/index.ts'
import type { Change, Step } from '#src/model/note.ts'

/** The path is enough for a person who sees the page. */
const path = (address: string) => address.replace(/^[a-z]+:\/\/[^/?#]*/i, '') || '/'
const named = (tag = '', label = '') => (label && label !== tag ? `${tag} «${label}»` : tag)

export function stepText({ kind, tag, label, value, times }: Step) {
  const what = {
    click: 'inspect.click',
    input: 'inspect.input',
    key: 'inspect.key',
    address: 'inspect.address',
  }
  const text = `${t(what[kind] as 'inspect.click')} ${kind === 'address' ? path(value!) : (value ?? named(tag, label))}`
  return times ? `${text} × ${times}` : text
}

export function changeText({ what, ref, tag, label, moved, resized, text, attributes, more }: Change) {
  const signed = (n: number) => (n > 0 ? '+' : '') + n
  const details = [
    text && `«${text.from}» → «${text.to}»`,
    moved && t('inspect.moved', { x: signed(moved[0]), y: signed(moved[1]) }),
    resized && t('inspect.resized', { w: signed(resized[0]), h: signed(resized[1]) }),
    attributes,
    more && t('inspect.more', { count: more }),
  ].filter(Boolean)
  // The words before and after say what the element is.
  const name = (ref ? `@${ref} ` : '') + (text ? tag : named(tag, label))
  const kind = what === 'changed' ? '' : t(what === 'gone' ? 'inspect.gone' : 'inspect.appeared') + ' '
  return kind + [name, ...details].join(' · ')
}
