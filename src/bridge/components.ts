const most = 50

/**
 * Runs in the page's own world, where a development build keeps the file of a component on its
 * elements. It is sent there as text, so it uses nothing from this module.
 */
function read(selectors: string[]) {
  const files = (el: any) => {
    const found: unknown[] = [el.__svelte_meta?.loc?.file, el.getAttribute('data-astro-source-file')]
    for (let c = el.__vueParentComponent, i = 0; c && i < 3; c = c.parent, i++) found.push(c.type?.__file)
    for (let c = el.__vue__, i = 0; c && i < 3; c = c.$parent, i++) found.push(c.$options?.__file)
    const fiber = Object.keys(el).find((key) => key.startsWith('__reactFiber$'))
    for (let f = fiber && el[fiber], i = 0; f && i < 3; f = f._debugOwner, i++)
      // React 19 keeps the stack of the call that created the element instead of the file.
      found.push(f._debugSource?.fileName ?? f._debugStack?.stack)
    return found.filter((value) => typeof value === 'string').map((value) => value.slice(0, 4000))
  }
  return selectors.map((selector) => {
    try {
      for (let el = document.querySelector(selector); el; el = el.parentElement) {
        const found = files(el)
        if (found.length) return found
      }
    } catch {
      // The page may have changed since, or guards its objects.
    }
    return []
  })
}

const component = /\.(?:vue|svelte|astro|[jt]sx)$/i
const sourceFolders = new Set(['src', 'app', 'pages', 'components', 'layouts', 'views'])

/** A search hint from a component path, address or call stack. The page gives us no project root. */
export function projectPath(value: string) {
  const calls = value
    .split('\n')
    .flatMap((line) => /^\s*at (?:.*? \()?(.+?):\d+:\d+\)?$/.exec(line)?.[1] ?? [])
  for (const place of calls.length ? calls : [value]) {
    const path = place.replace(/[?#].*$/, '').replaceAll('\\', '/')
    if (!component.test(path)) continue
    const parts = path.replace(/^(?:[\w+.-]+:)?\/\/[^/]*\//, '/').split('/')
    if (parts.includes('node_modules')) continue

    // Only a relative path can identify a workspace package. On disk, apps and packages
    // can be personal folders. Start at the nearest source folder or use the filename.
    const relative = /^(?:\.\/)?(?:apps|packages)\/[^/]+\/src\//.test(path) && !parts.includes('..')
    const boundary = parts.findLastIndex((part) => part === '..' || part === 'apps' || part === 'packages')
    const start = parts.findLastIndex((part) => sourceFolders.has(part))
    const inside = relative ? path.replace(/^\.\//, '') : parts.slice(start > boundary ? start : -1).join('/')
    // The page sets this value, so only what a path consists of passes.
    if (/^[\p{L}\p{N}_@()[\]$.+~/ -]{1,200}$/u.test(inside)) return inside
  }
}

/** The files of the components that drew these elements, the closest first. */
export async function componentFiles(tabId: number, selectors: unknown): Promise<string[][]> {
  if (!Array.isArray(selectors) || !selectors.every((value) => typeof value === 'string')) return []
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: read,
    args: [selectors.slice(0, most)],
  })
  return (result ?? []).map((found) => [...new Set(found.flatMap((value) => projectPath(value) ?? []))])
}
