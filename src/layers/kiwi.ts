/**
 * Reads the Kiwi binary format by walking the schema that comes with the data. The usual
 * decoder turns that schema into JavaScript and runs it. Here it comes from the clipboard,
 * and an extension must not run code from outside anyway.
 */
type Field = { name: string; type: number; array: boolean }
type Definition = { name: string; kind: number; fields: Field[]; byNumber: Map<number, Field> }

const ENUM = 0
const STRUCT = 1
const text = new TextDecoder()

function reader(bytes: Uint8Array) {
  const view = new DataView(new ArrayBuffer(4))
  let at = 0
  function byte() {
    if (at >= bytes.length) throw new RangeError('Unexpected end of data')
    return bytes[at++]
  }
  function uint() {
    let value = 0
    for (let shift = 0; shift < 35; shift += 7) {
      const next = byte()
      value |= (next & 127) << shift
      if (!(next & 128)) break
    }
    return value >>> 0
  }
  function int() {
    const value = uint()
    return value & 1 ? ~(value >>> 1) : value >>> 1
  }
  function ulong() {
    let value = 0n
    for (let shift = 0n; ; shift += 7n) {
      const next = byte()
      if (shift === 56n) return value | (BigInt(next) << shift)
      value |= BigInt(next & 127) << shift
      if (!(next & 128)) return value
    }
  }
  function long() {
    const value = ulong()
    return value & 1n ? ~(value >> 1n) : value >> 1n
  }
  function float() {
    const first = byte()
    if (!first) return 0
    const bits = first | (byte() << 8) | (byte() << 16) | (byte() << 24)
    view.setInt32(0, (bits << 23) | (bits >>> 9))
    return view.getFloat32(0)
  }
  function string() {
    const start = at
    while (byte());
    return text.decode(bytes.subarray(start, at - 1))
  }
  function skip(size: number) {
    if (size > bytes.length - at) throw new RangeError('Unexpected end of data')
    at += size
  }
  // In the order of the numbers that stand for them in a schema.
  const primitives = [() => !!byte(), byte, int, uint, float, string, long, ulong]
  return { byte, uint, int, string, skip, primitives, left: () => bytes.length - at }
}

function definitions(bytes: Uint8Array) {
  const { byte, uint, int, string } = reader(bytes)
  const list: Definition[] = []
  for (let left = uint(); left--;) {
    const definition: Definition = { name: string(), kind: byte(), fields: [], byNumber: new Map() }
    for (let more = uint(); more--;) {
      const field = { name: string(), type: int(), array: !!(byte() & 1) }
      definition.fields.push(field)
      definition.byNumber.set(uint(), field)
    }
    list.push(definition)
  }
  return list
}

/** The message named `root`. Byte arrays, such as shapes and pictures, are left out. */
export function decode(schema: Uint8Array, data: Uint8Array, root: string): unknown {
  const known = definitions(schema)
  const source = reader(data)
  function value(type: number): unknown {
    if (type < 0) return source.primitives[~type]()
    const { kind, fields, byNumber } = known[type]
    if (kind === ENUM) return byNumber.get(source.uint())?.name
    // Names come from the data, so there must be no prototype to reach.
    const found: Record<string, unknown> = Object.create(null)
    if (kind === STRUCT) {
      for (const field of fields) found[field.name] = read(field)
      return found
    }
    for (let number; (number = source.uint());) {
      const field = byNumber.get(number)
      if (!field) throw new RangeError('Unknown field')
      found[field.name] = read(field)
    }
    return found
  }
  function read({ type, array }: Field) {
    if (!array) return value(type)
    const size = source.uint()
    if (type === -2) return source.skip(size)
    if (size > source.left()) throw new RangeError('Unexpected end of data')
    return Array.from({ length: size }, () => value(type))
  }
  return value(known.findIndex(({ name }) => name === root))
}
