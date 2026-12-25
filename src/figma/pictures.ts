// A copied picture element starts loading by itself, and the browser adds the cookies of
// the picture's site. Build every copy anonymous instead.
// These properties live in the extension's own world: the page never sees them.
export function anonymous(el: Element) {
  if (el instanceof HTMLVideoElement && el.poster) {
    const { poster, offsetWidth, offsetHeight } = el
    Object.defineProperty(el, 'poster', { value: '', configurable: true })
    if (el.played.length || el.currentTime) return
    const picture = document.createElement('img')
    picture.crossOrigin = 'anonymous'
    picture.src = poster
    picture.style.cssText = `box-sizing:border-box;width:${offsetWidth}px;height:${offsetHeight}px;object-fit:contain`
    return picture
  }
  if (!el.matches('img,image,input[type=image]')) return
  // `cloneNode` itself would load a picture that the browser remembers.
  el.cloneNode = () => {
    const copy = document.createElementNS(el.namespaceURI, el.localName)
    copy.setAttribute('crossorigin', 'anonymous')
    for (const attr of el.attributes) {
      // An image button cannot load anonymously.
      if (attr.name === 'crossorigin' || (el.localName === 'input' && attr.name === 'src')) continue
      copy.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
    }
    return copy
  }
}

export function release(el: Element) {
  for (const name of ['poster', 'cloneNode'] as const) delete (el as Partial<HTMLVideoElement>)[name]
}
