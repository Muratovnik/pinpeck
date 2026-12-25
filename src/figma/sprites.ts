const links = ['href', 'xlink:href']

/** The parts of a drawing that this one is made with. */
const used = (part: Element) =>
  [part, ...part.querySelectorAll('*')].flatMap((el) =>
    [...el.attributes].flatMap(({ name, value }) => {
      const [, id] = value.match(links.includes(name) ? /^#(.+)/ : /url\(["']?#([^"')]+)/) ?? []
      return id ?? []
    }),
  )

async function read(url: string) {
  try {
    // Like the pictures, without the cookies of the site. The page itself has the file already.
    const signal = AbortSignal.timeout(3000)
    const answer = await fetch(url, { credentials: 'omit', cache: 'force-cache', signal })
    if (answer.ok) return new DOMParser().parseFromString(await answer.text(), 'image/svg+xml')
  } catch {
    // The icon stays empty.
  }
}

/** Many sites keep their icons in one file of its own. Take those that the copy shows into the copy. */
export async function embed(copy: Element) {
  const files = new Map<string, ReturnType<typeof read>>()
  const [here] = document.URL.split('#')
  for (const use of copy.querySelectorAll('use')) {
    const link = links.map((name) => use.getAttribute(name)).find(Boolean)
    if (!link || link.startsWith('#') || !URL.canParse(link, document.baseURI)) continue
    const { href, hash, origin } = new URL(link, document.baseURI)
    const id = decodeURIComponent(hash.slice(1))
    const [url] = href.split('#')
    // The browser does not show the icons of another site.
    if (!id || origin !== location.origin) continue
    for (const name of links) use.removeAttribute(name)
    use.setAttribute('href', '#' + id)
    if (url === here) continue
    if (!files.has(url)) files.set(url, read(url))
    const file = await files.get(url)
    const svg = use.ownerSVGElement
    if (!file || !svg) continue
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    const known = new Set<string>()
    for (const wanted = [id]; wanted.length;) {
      const name = wanted.pop()!
      const part = known.has(name) || file.getElementById(name)
      known.add(name)
      if (!(part instanceof Element)) continue
      defs.append(document.importNode(part, true))
      wanted.push(...used(part))
    }
    svg.prepend(defs)
  }
}
