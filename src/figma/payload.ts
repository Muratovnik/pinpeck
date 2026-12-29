import { FigmaError } from '#src/figma/error.ts'
import { arrange } from '#src/figma/arrange.ts'
import { families, fontName, type Families } from '#src/figma/families.ts'
import { decorate, type Layer } from '#src/figma/layer.ts'
import type { Layout } from '#src/figma/layout.ts'
import { cleanPicture, decodeText, encodeText } from '#src/figma/svg.ts'

type Asset = { url: string; blob: { type: string; base64Blob: string } }
type Font = { familyName: string; usages: unknown[] }
type Area = { x: number; y: number; width: number; height: number }
type Page = {
  documentTitle: string
  root: Layer
  documentRect: Area
  viewportRect: Area
  assets: Record<string, Asset>
  fonts: Record<string, Font>
}

// `currentSrc` is the key of the picture's bytes. The rest is what a field shows when empty.
const kept = new Set(['currentSrc', 'width', 'height', 'type', 'placeholder'])
/** What only some elements keep. A field has a value like a list item, and that one stays on the page. */
const own: Record<string, string[]> = {
  OL: ['start', 'reversed'],
  LI: ['value'],
  TD: ['colspan', 'rowspan'],
  TH: ['colspan', 'rowspan'],
}
const link = /url\(\s*("[^"]*"|'[^']*'|[^)]*)\s*\)/g

function decode(html: string, name: string) {
  const match = html.match(new RegExp(`\\(${name}\\)([A-Za-z0-9+/=]+)\\(/${name}\\)`))
  if (!match) throw new FigmaError('figmaFormat')
  return JSON.parse(decodeText(match[1]))
}

function cleanLayer(layer: Layer) {
  const { attributes = {}, styles = {}, childNodes = [] } = layer
  for (const name of Object.keys(attributes))
    if (
      !(kept.has(name) || own[layer.tag!]?.includes(name)) ||
      (name === 'currentSrc' && !attributes[name].startsWith('data:'))
    )
      delete attributes[name]
  if (attributes.currentSrc) attributes.currentSrc = cleanPicture(attributes.currentSrc)
  for (const [name, value] of Object.entries(styles))
    if (value.includes('url('))
      styles[name] = value.replace(link, (match, quoted: string) => {
        const url = quoted.replace(/^["']|["']$/g, '')
        if (url.startsWith('#')) return match
        return url.startsWith('data:') ? `url("${cleanPicture(url)}")` : 'none'
      })
  childNodes.forEach(cleanLayer)
}

function cleanAsset([key, { blob }]: [string, Asset]): [string, Asset] {
  const url = cleanPicture(key)
  if (url === key) return [key, { url, blob }]
  const base64 = encodeText(decodeURIComponent(url.slice(url.indexOf(',') + 1)))
  return [url, { url, blob: { ...blob, base64Blob: 'data:application/octet-stream;base64,' + base64 } }]
}

function nameFonts(fonts: Font[], { found }: Families) {
  const named: Record<string, Font> = {}
  for (const font of fonts) {
    const name = fontName(font.familyName)
    for (const familyName of found.get(name) ?? [name]) {
      const key = familyName.toLowerCase()
      named[key] = { ...font, familyName, usages: [...(named[key]?.usages ?? []), ...font.usages] }
    }
  }
  return named
}

/** Rebuild the exporter's clipboard markup from the layers alone. */
export function cleanHtml(html: string, layouts: Layout[]) {
  const { dataType, source, capturedAtIso } = decode(html, 'figmeta')
  const pages: Page[] = decode(html, 'figh2d')
  if (dataType !== 'h2d' || !pages[0]?.root) throw new FigmaError('figmaFormat')
  for (const page of pages) {
    page.documentTitle = ''
    const fonts = families()
    arrange(page.root, layouts, fonts)
    decorate(page.root, (url) => {
      page.assets[url] = {
        url,
        blob: {
          type: 'image/png',
          base64Blob: url.replace('data:image/png', 'data:application/octet-stream'),
        },
      }
    })
    cleanLayer(page.root)
    const { width, height } = page.root.rect
    page.documentRect = page.viewportRect = { x: 0, y: 0, width, height }
    page.fonts = nameFonts(Object.values(page.fonts), fonts)
    const layers = JSON.stringify(page.root)
    page.assets = Object.fromEntries(
      Object.entries(page.assets)
        .map(cleanAsset)
        // Bytes of a picture whose layer is gone.
        .filter(([key]) => layers.includes(JSON.stringify(key).slice(1, -1))),
    )
  }
  const meta = encodeText(JSON.stringify({ dataType, source, capturedAtIso }))
  const data = encodeText(JSON.stringify(pages))
  return `<span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span><span data-h2d="<!--(figh2d)${data}(/figh2d)-->"></span>`
}
