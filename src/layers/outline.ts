import { MAX_LAYERS_TEXT } from '#src/model/files.ts'

type Guid = { sessionID: number; localID: number }
type Reference = { guid?: Guid; assetRef?: { key: string } }
type Color = { r: number; g: number; b: number; a: number }
type Vector = { x: number; y: number }
type Matrix = { m00: number; m01: number; m02: number; m10: number; m11: number; m12: number }
type Length = { value: number; units: 'RAW' | 'PIXELS' | 'PERCENT' }
type Data = {
  value?: {
    alias?: Reference
    boolValue?: boolean
    textValue?: string
    textDataValue?: { characters?: string }
    propRefValue?: { defId?: Guid }
  }
}
type Bindings = { entries?: { variableField?: string; variableData?: Data }[] }
type Paint = {
  type?: string
  visible?: boolean
  opacity?: number
  color?: Color
  colorVar?: Data
  stops?: { color: Color; position: number }[]
  transform?: Matrix
  imageScaleMode?: string
}
type Effect = {
  type?: string
  visible?: boolean
  offset?: Vector
  radius?: number
  spread?: number
  color?: Color
}
type TextStyle = {
  fontName?: { family: string; style: string }
  fontSize?: number
  lineHeight?: Length
  letterSpacing?: Length
  textCase?: string
  textDecoration?: string
  fillPaints?: Paint[]
  styleIdForText?: Reference
  styleIdForFill?: Reference
}
type Layer = TextStyle & {
  guid?: Guid
  key?: string
  overrideKey?: Guid
  parentIndex?: { guid?: Guid; position?: string }
  type?: string
  name?: string
  visible?: boolean
  internalOnly?: boolean
  isStateGroup?: boolean
  resizeToFit?: boolean
  size?: Vector
  transform?: Matrix
  opacity?: number
  blendMode?: string
  strokePaints?: Paint[]
  styleIdForStrokeFill?: Reference
  styleIdForEffect?: Reference
  strokeWeight?: number
  strokeAlign?: string
  borderStrokeWeightsIndependent?: boolean
  borderTopWeight?: number
  borderRightWeight?: number
  borderBottomWeight?: number
  borderLeftWeight?: number
  dashPattern?: number[]
  effects?: Effect[]
  cornerRadius?: number
  rectangleTopLeftCornerRadius?: number
  rectangleTopRightCornerRadius?: number
  rectangleBottomRightCornerRadius?: number
  rectangleBottomLeftCornerRadius?: number
  frameMaskDisabled?: boolean
  stackMode?: string
  stackSpacing?: number
  stackCounterSpacing?: number
  stackHorizontalPadding?: number
  stackVerticalPadding?: number
  stackPaddingRight?: number
  stackPaddingBottom?: number
  stackPrimarySizing?: string
  stackCounterSizing?: string
  stackPrimaryAlignItems?: string
  stackCounterAlignItems?: string
  stackChildPrimaryGrow?: number
  stackChildAlignSelf?: string
  stackPositioning?: string
  stackWrap?: string
  gridRowGap?: number
  gridColumnGap?: number
  textData?: { characters?: string; characterStyleIDs?: number[]; styleOverrideTable?: StyledRun[] }
  textAlignHorizontal?: string
  textAutoResize?: string
  textTruncation?: string
  maxLines?: number
  symbolData?: { symbolID?: Guid; symbolOverrides?: Override[] }
  overriddenSymbolID?: Guid
  componentPropDefs?: { id: Guid; name?: string; parentPropDefId?: Guid }[]
  componentPropAssignments?: {
    defID?: Guid
    value?: { boolValue?: boolean; textValue?: { characters?: string }; guidValue?: Guid }
    varValue?: Data
  }[]
  componentPropRefs?: { defID?: Guid; componentPropNodeField?: string; isDeleted?: boolean }[]
  parameterConsumptionMap?: Bindings
  variableConsumptionMap?: Bindings
}
type StyledRun = TextStyle & { styleID?: number }
type Override = Layer & { guidPath?: { guids?: Guid[] } }
export type Scene = { nodeChanges?: Layer[] }

const key = (guid?: Guid) => (guid ? guid.sessionID + ':' + guid.localID : '')
const num = (value: number) => String(+value.toFixed(2))
const words = (value: string) => value.toLowerCase().replaceAll('_', '-')
const line = (value = '') => value.replace(/\s+/g, ' ').trim().slice(0, 120)
const hex = ({ r, g, b }: Color) =>
  '#' +
  [r, g, b].map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('').toUpperCase() // prettier-ignore

function tint(color: Color, opacity = 1) {
  const alpha = Math.round(color.a * opacity * 100)
  return hex(color) + (alpha < 100 ? ` ${alpha}%` : '')
}
function length({ value, units }: Length) {
  return units === 'PIXELS' ? num(value) : num(units === 'RAW' ? value * 100 : value) + '%'
}
/** Four sides or corners the way CSS shortens them. */
function sides(values: number[]) {
  const [top, right, bottom, left] = values.map(num)
  if (left !== right) return [top, right, bottom, left].join(' ')
  if (top !== bottom) return [top, right, bottom].join(' ')
  return top === right ? top : top + ' ' + right
}
function gradient({ type, stops = [], transform }: Paint, { x, y }: Vector) {
  const colors = stops.map(({ color, position }) => `${tint(color)} ${Math.round(position * 100)}%`)
  if (type !== 'GRADIENT_LINEAR') return `${words(type!.slice(9))}-gradient(${colors.join(', ')})`
  const { m00, m01 } = transform ?? { m00: 1, m01: 0 }
  const angle = Math.round((Math.atan2(m00 / (x || 1), -m01 / (y || 1)) * 180) / Math.PI + 360) % 360
  return `linear-gradient(${angle}deg, ${colors.join(', ')})`
}

/** A long text says what stands there without all of its words. */
function quoted(text: string) {
  return JSON.stringify(text.slice(0, 1000)) + (text.length > 1000 ? ` … ${text.length} characters` : '')
}

const kinds: Record<string, string> = {
  ROUNDED_RECTANGLE: 'rectangle',
  REGULAR_POLYGON: 'polygon',
  SYMBOL: 'component',
}
const directions: Record<string, string> = { HORIZONTAL: 'row', VERTICAL: 'column', GRID: 'grid' }

/**
 * Writes the copied layers as an indented list: what stands inside what, sizes, layout, colors,
 * type and components. A component is described once, after the layers that use it.
 */
export function outline({ nodeChanges = [] }: Scene, limit = MAX_LAYERS_TEXT - 100) {
  const layers = new Map<string, Layer>()
  const shared = new Map<string, Layer>()
  const inside = new Map<string, Layer[]>()
  const properties = new Map<string, { name?: string; parentPropDefId?: Guid }>()
  for (const layer of nodeChanges) {
    layers.set(key(layer.guid), layer)
    if (layer.key) shared.set(layer.key, layer)
    const parent = key(layer.parentIndex?.guid)
    inside.set(parent, [...(inside.get(parent) ?? []), layer])
    for (const property of layer.componentPropDefs ?? []) properties.set(key(property.id), property)
  }
  const place = ({ parentIndex }: Layer) => parentIndex?.position ?? ''
  for (const list of inside.values()) list.sort((a, b) => (place(a) < place(b) ? -1 : 1))
  const children = ({ guid }: Layer) => inside.get(key(guid)) ?? []

  const named = (reference?: Reference) =>
    line((layers.get(key(reference?.guid)) ?? shared.get(reference?.assetRef?.key ?? ''))?.name)
  function property(guid?: Guid) {
    let found = properties.get(key(guid))
    for (let depth = 0; found && !found.name && depth < 8; depth++)
      found = properties.get(key(found.parentPropDefId))
    return line(found?.name)
  }
  const source = ({ overriddenSymbolID, symbolData }: Layer) =>
    layers.get(key(overriddenSymbolID ?? symbolData?.symbolID))
  function component(symbol: Layer) {
    const set = layers.get(key(symbol.parentIndex?.guid))
    return line(set?.isStateGroup ? `${set.name} / ${symbol.name}` : symbol.name)
  }

  function paints(list: Paint[] = [], size: Vector = { x: 1, y: 1 }, style?: Reference) {
    const seen = list
      .filter(({ visible }) => visible !== false)
      .map((paint) => {
        const { type = '', color, colorVar, opacity = 1, imageScaleMode } = paint
        const share = opacity < 1 && type !== 'SOLID' ? ` ${Math.round(opacity * 100)}%` : ''
        if (type.startsWith('GRADIENT')) return gradient(paint, size) + share
        if (type === 'SOLID' && color)
          return [named(colorVar?.value?.alias), tint(color, opacity)].filter(Boolean).join(' ')
        return words(type) + (imageScaleMode ? ' ' + words(imageScaleMode) : '') + share
      })
    if (!seen.length) return ''
    // Figma keeps the topmost paint last, CSS writes it first.
    return [named(style) && `style "${named(style)}"`, seen.reverse().join(', ')].filter(Boolean).join(' ')
  }
  function type(style: TextStyle) {
    const { fontName, fontSize, lineHeight, letterSpacing, textCase, textDecoration, styleIdForText } = style
    const automatic = !lineHeight || (lineHeight.units !== 'PIXELS' && length(lineHeight) === '100%')
    const name = named(styleIdForText)
    return [
      name && `style "${name}"`,
      fontName && `${fontName.family} ${fontName.style}`,
      fontSize !== undefined && num(fontSize) + (automatic ? '' : '/' + length(lineHeight)),
      letterSpacing?.value && `letter-spacing ${length(letterSpacing)}`,
      textCase && textCase !== 'ORIGINAL' && words(textCase),
      textDecoration && textDecoration !== 'NONE' && words(textDecoration),
    ]
      .filter(Boolean)
      .join(' ')
  }
  /** Parts of a text that look different from the rest of it. */
  function runs(layer: Layer) {
    const { characters = '', characterStyleIDs = [], styleOverrideTable = [] } = layer.textData ?? {}
    const found: string[] = []
    for (let from = 0; from < characterStyleIDs.length;) {
      const style = characterStyleIDs[from]
      let to = from + 1
      while (to < characterStyleIDs.length && characterStyleIDs[to] === style) to++
      const own = style && styleOverrideTable.find(({ styleID }) => styleID === style)
      const part = characters.slice(from, to)
      if (own && part.trim()) {
        const look = [type({ ...layer, ...own }), own.fillPaints && paints(own.fillPaints)]
        found.push(`${quoted(part.trim())} in ${look.filter(Boolean).join(', ')}`)
      }
      from = to
    }
    return found
  }

  function kind({ type = '', isStateGroup, resizeToFit }: Layer) {
    if (isStateGroup) return 'component set'
    return resizeToFit ? 'group' : (kinds[type] ?? words(type))
  }
  /** The size and place of a layer, and what sets them: `fill` the parent or `hug` the content. */
  function placement(layer: Layer, parent?: Layer) {
    const { size, stackMode = 'NONE', stackPrimarySizing, stackCounterSizing, textAutoResize } = layer
    if (!size) return []
    const flows = parent?.stackMode && parent.stackMode !== 'NONE' && layer.stackPositioning !== 'ABSOLUTE'
    const across = parent?.stackMode === 'VERTICAL'
    const grows = !!flows && !!layer.stackChildPrimaryGrow
    const stretches = !!flows && layer.stackChildAlignSelf === 'STRETCH'
    const primary = stackMode !== 'NONE' && stackPrimarySizing !== 'FIXED'
    const counter = stackMode !== 'NONE' && !!stackCounterSizing && stackCounterSizing !== 'FIXED'
    const turned = stackMode === 'VERTICAL'
    const hugs = {
      x: textAutoResize === 'WIDTH_AND_HEIGHT' || (turned ? counter : primary),
      y: textAutoResize === 'WIDTH_AND_HEIGHT' || textAutoResize === 'HEIGHT' || (turned ? primary : counter),
    }
    const fills = { x: across ? stretches : grows, y: across ? grows : stretches }
    const side = (axis: 'x' | 'y') => num(size[axis]) + (fills[axis] ? ' fill' : hugs[axis] ? ' hug' : '')
    const { m00, m02, m10, m12 } = layer.transform ?? { m00: 1, m02: 0, m10: 0, m12: 0 }
    const angle = Math.round((Math.atan2(m10, m00) * 180) / Math.PI)
    return [
      `${side('x')} × ${side('y')}`,
      parent && !flows && !parent.isStateGroup && `at ${num(m02)}, ${num(m12)}`,
      angle && `rotated ${angle}°`,
    ]
  }
  function layout(layer: Layer) {
    const { stackMode = 'NONE', stackPrimaryAlignItems: justify, stackCounterAlignItems: align } = layer
    if (stackMode === 'NONE') return
    const { stackVerticalPadding: top = 0, stackHorizontalPadding: left = 0 } = layer
    const padding = sides([top, layer.stackPaddingRight ?? 0, layer.stackPaddingBottom ?? 0, left])
    const wraps = layer.stackWrap === 'WRAP'
    const gap =
      stackMode === 'GRID'
        ? sides([layer.gridRowGap ?? 0, layer.gridColumnGap ?? 0].flatMap((value, _, all) => [value, all[1]]))
        : num(layer.stackSpacing ?? 0) +
          (wraps && layer.stackCounterSpacing ? ' between lines ' + num(layer.stackCounterSpacing) : '')
    return [
      directions[stackMode],
      wraps && 'wrap',
      justify?.startsWith('SPACE') || gap === '0' ? '' : 'gap ' + gap,
      padding !== '0' && 'padding ' + padding,
      justify && justify !== 'MIN' && 'justify ' + words(justify),
      align && align !== 'MIN' && 'align ' + words(align),
    ]
      .filter(Boolean)
      .join(' ')
  }
  function border(layer: Layer) {
    const color = paints(layer.strokePaints, layer.size, layer.styleIdForStrokeFill)
    if (!color) return
    const { strokeWeight = 1, strokeAlign = 'CENTER', dashPattern } = layer
    const { borderTopWeight = 0, borderRightWeight = 0, borderBottomWeight = 0, borderLeftWeight = 0 } = layer
    const width = layer.borderStrokeWeightsIndependent
      ? sides([borderTopWeight, borderRightWeight, borderBottomWeight, borderLeftWeight])
      : num(strokeWeight)
    const dashes = dashPattern?.length ? ` dashed ${dashPattern.map(num).join(' ')}` : ''
    return `border ${width} ${words(strokeAlign)}${dashes} ${color}`
  }
  function radius(layer: Layer) {
    const corners = [
      layer.rectangleTopLeftCornerRadius,
      layer.rectangleTopRightCornerRadius,
      layer.rectangleBottomRightCornerRadius,
      layer.rectangleBottomLeftCornerRadius,
    ].map((corner) => corner ?? layer.cornerRadius ?? 0)
    return corners.some(Boolean) && 'radius ' + sides(corners)
  }
  function effects({ effects = [], styleIdForEffect }: Layer) {
    const name = named(styleIdForEffect)
    return effects
      .filter(({ visible }) => visible !== false)
      .map(({ type = '', offset = { x: 0, y: 0 }, radius = 0, spread = 0, color }) => {
        const label = type === 'DROP_SHADOW' ? 'shadow' : words(type)
        const shadow = type.endsWith('SHADOW') && color
        const value = shadow
          ? [offset.x, offset.y, radius, spread].map(num).join(' ') + ' ' + tint(color)
          : num(radius)
        return [label, name && `style "${name}"`, value].filter(Boolean).join(' ')
      })
  }
  function clips(layer: Layer) {
    if (layer.frameMaskDisabled !== false || !layer.size) return
    const { x, y } = layer.size
    return children(layer).some(({ size, transform }) => {
      if (!size || !transform) return false
      const { m02, m12 } = transform
      return m02 < 0 || m12 < 0 || m02 + size.x > x + 0.5 || m12 + size.y > y + 0.5
    })
  }
  function bindings({ variableConsumptionMap, parameterConsumptionMap, componentPropRefs }: Layer) {
    const variables = (variableConsumptionMap?.entries ?? []).map(({ variableField, variableData }) => {
      const name = named(variableData?.value?.alias)
      return variableField && name && `${words(variableField)} = ${name}`
    })
    const parameters = [
      ...(parameterConsumptionMap?.entries ?? []).map(({ variableField, variableData }) => ({
        field: variableField,
        name: property(variableData?.value?.propRefValue?.defId),
      })),
      ...(componentPropRefs ?? [])
        .filter(({ isDeleted }) => !isDeleted)
        .map(({ defID, componentPropNodeField }) => ({
          field: componentPropNodeField,
          name: property(defID),
        })),
    ].map(
      ({ field, name }) =>
        field && name && `${field === 'TEXT_DATA' ? 'text' : words(field)} from property "${name}"`,
    )
    const list = (label: string, values: (string | undefined)[]) => {
      const known = [...new Set(values.filter(Boolean))]
      return known.length && label + known.join(', ')
    }
    return [list('variables ', variables), list('', parameters)]
  }
  /** What a layer looks like, one property a string, so that two layers can be compared. */
  function look(layer: Layer): string[] {
    const { type: node, opacity = 1, blendMode, textAlignHorizontal, textTruncation, maxLines } = layer
    const written = node === 'TEXT'
    const fill = paints(layer.fillPaints, layer.size, layer.styleIdForFill)
    return [
      written && quoted(layer.textData?.characters ?? ''),
      written && type(layer),
      layout(layer),
      fill && (written ? fill : 'fill ' + fill),
      border(layer),
      radius(layer),
      ...effects(layer),
      written &&
        textAlignHorizontal &&
        textAlignHorizontal !== 'LEFT' &&
        'align ' + words(textAlignHorizontal),
      written &&
        textTruncation === 'ENDING' &&
        `cut with an ellipsis${maxLines ? ` after ${maxLines} line${maxLines > 1 ? 's' : ''}` : ''}`,
      ...(written ? runs(layer) : []),
      opacity < 1 && `opacity ${Math.round(opacity * 100)}%`,
      blendMode && !['PASS_THROUGH', 'NORMAL'].includes(blendMode) && 'blend ' + words(blendMode),
      clips(layer) && 'clips content',
      ...bindings(layer),
    ].filter((part): part is string => !!part)
  }

  const text: string[] = []
  const described = new Set<Layer>()
  const used: Layer[] = []
  let size = 0
  let count = 0
  let total = 0
  function write(depth: number, name: string, parts: (string | false | 0 | undefined)[], counts = true) {
    if (counts) total++
    const row = `${'  '.repeat(depth)}- ${[name, parts.filter(Boolean).join(' · ')].filter(Boolean).join(' ')}`
    size += row.length + 1
    // Once a layer does not fit, the ones after it would lose their place in the tree.
    if (size > limit) return
    text.push(row)
    if (counts) count++
  }
  function title(layer: Layer, label: string) {
    const name = line(layer.name)
    return (
      (layer.type === 'TEXT' && name === line(layer.textData?.characters) ? '' : name + ' ') + `[${label}]`
    )
  }
  /** The layer inside a component that an override names, through nested instances if needed. */
  function target(from: Layer, path: Guid[]) {
    const names: string[] = []
    let at: Layer | undefined = from
    let parent: Layer | undefined
    for (const guid of path) {
      const within: Layer | undefined = at?.type === 'INSTANCE' ? source(at) : at
      const queue: Layer[] = within ? [within] : []
      let found: Layer | undefined
      for (let next; !found && (next = queue.shift());) {
        for (const child of children(next)) {
          if (key(child.overrideKey ?? child.guid) === key(guid) || key(child.guid) === key(guid)) {
            found = child
            parent = next
          }
          queue.push(child)
        }
      }
      if (!found) return
      at = found
      names.push(line(found.name))
    }
    return { layer: at!, parent, name: names.join(' / ') }
  }
  function assigned({ componentPropAssignments = [] }: Layer) {
    return componentPropAssignments.flatMap(({ defID, value, varValue }) => {
      const name = property(defID)
      const data = varValue?.value
      const chosen =
        value?.textValue?.characters ??
        data?.textDataValue?.characters ??
        data?.textValue ??
        value?.boolValue ??
        data?.boolValue
      const swapped = layers.get(key(value?.guidValue))
      if (!name || (chosen === undefined && !swapped)) return []
      return [`${name}=${JSON.stringify(chosen ?? component(swapped!))}`]
    })
  }
  function instance(layer: Layer, parent: Layer | undefined, depth: number) {
    const symbol = source(layer)
    if (symbol && !used.includes(symbol)) used.push(symbol)
    const from = [symbol && component(symbol), ...assigned(layer)].filter(Boolean).join(', ')
    const usual = new Set(symbol && look(symbol))
    const own = look(layer).filter((part) => !usual.has(part))
    write(depth, title(layer, from ? 'instance of ' + from : 'instance'), [
      ...placement(layer, parent),
      ...own,
    ])
    if (!symbol) return
    for (const { guidPath, ...change } of layer.symbolData?.symbolOverrides ?? []) {
      const found = target(symbol, guidPath?.guids ?? [])
      if (!found?.name) continue
      const changed = { ...found.layer, ...change }
      const before = new Set(look(found.layer))
      const swapped = change.overriddenSymbolID && source(changed)
      if (swapped && !used.includes(swapped)) used.push(swapped)
      const differs = [
        change.visible === false && 'hidden',
        change.visible === true && found.layer.visible === false && 'shown',
        swapped && 'swapped for ' + component(swapped),
        ...assigned(change),
        ...look(changed).filter((part) => !before.has(part)),
      ].filter(Boolean)
      if (differs.length) write(depth + 1, `${found.name} [changed here]`, differs, false)
    }
  }
  function tree(layer: Layer, parent: Layer | undefined, depth: number, name?: string) {
    described.add(layer)
    if (layer.visible === false) return write(depth, title(layer, kind(layer)), ['hidden'])
    if (layer.type === 'INSTANCE') return instance(layer, parent, depth)
    write(depth, name ? `${name} [${kind(layer)}]` : title(layer, kind(layer)), [
      ...placement(layer, parent),
      ...look(layer),
    ])
    for (const child of children(layer)) tree(child, layer, depth + 1)
  }

  const roots = nodeChanges
    .filter(({ type, internalOnly }) => type === 'CANVAS' && !internalOnly)
    .flatMap(children)
  for (const root of roots) tree(root, undefined, 0)
  // Describing a component can bring in the components it uses.
  let heading = false
  for (const symbol of used) {
    if (described.has(symbol)) continue
    if (!heading) text.push('', 'Components')
    heading = true
    tree(symbol, undefined, 0, component(symbol))
  }
  if (count < total) text.push(`… ${total - count} more layers did not fit`)
  const name = line(roots.map((root) => root.name).join(', ')) || 'Figma'
  return { name, layers: text.join('\n'), count, total }
}
