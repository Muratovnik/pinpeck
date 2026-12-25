import { deflateRawSync, zstdCompressSync } from 'node:zlib'
import { compileSchema, encodeBinarySchema, parseSchema } from 'kiwi-schema'

/** The part of Figma's schema that the fragments below use, with its own names and kinds. */
const schema = parseSchema(`
enum NodeType { DOCUMENT = 1; CANVAS = 2; FRAME = 4; VECTOR = 6; TEXT = 13; SYMBOL = 15; INSTANCE = 16; VARIABLE = 28; }
enum PaintType { SOLID = 0; GRADIENT_LINEAR = 1; IMAGE = 5; }
enum StackMode { NONE = 0; HORIZONTAL = 1; VERTICAL = 2; }
enum StackSize { FIXED = 0; RESIZE_TO_FIT = 1; RESIZE_TO_FIT_WITH_IMPLICIT_SIZE = 2; }
enum StackAlign { MIN = 0; CENTER = 1; MAX = 2; STRETCH = 3; SPACE_BETWEEN = 4; }
enum StackWrap { NO_WRAP = 0; WRAP = 1; }
enum StrokeAlign { CENTER = 0; INSIDE = 1; OUTSIDE = 2; }
enum NumberUnits { RAW = 0; PIXELS = 1; PERCENT = 2; }
enum TextAutoResize { NONE = 0; WIDTH_AND_HEIGHT = 1; HEIGHT = 2; }
enum VariableField { TEXT_DATA = 11; STACK_SPACING = 5; }
struct GUID { uint sessionID; uint localID; }
struct Color { float r; float g; float b; float a; }
struct Vector { float x; float y; }
struct Matrix { float m00; float m01; float m02; float m10; float m11; float m12; }
struct ParentIndex { GUID guid; string position; }
struct FontName { string family; string style; string postscript; }
struct Number { float value; NumberUnits units; }
message AssetRef { string key = 1; }
message Reference { GUID guid = 1; AssetRef assetRef = 2; }
message PropRef { GUID defId = 1; }
message TextData { string characters = 1; uint[] characterStyleIDs = 2; NodeChange[] styleOverrideTable = 3; }
message AnyValue { bool boolValue = 1; string textValue = 2; TextData textDataValue = 3; Reference alias = 4; PropRef propRefValue = 5; }
message VariableData { AnyValue value = 1; }
message MapEntry { VariableField variableField = 1; VariableData variableData = 2; }
message VariableDataMap { MapEntry[] entries = 1; }
message Paint { PaintType type = 1; Color color = 2; float opacity = 3; bool visible = 4; VariableData colorVar = 5; byte[] thumbHash = 6; }
message ComponentPropDef { GUID id = 1; string name = 2; GUID parentPropDefId = 3; }
message ComponentPropAssignment { GUID defID = 1; VariableData varValue = 2; }
message GUIDPath { GUID[] guids = 1; }
message SymbolData { GUID symbolID = 1; NodeChange[] symbolOverrides = 2; }
message NodeChange {
  GUID guid = 1; ParentIndex parentIndex = 2; NodeType type = 3; string name = 4; bool visible = 5; bool internalOnly = 6;
  Vector size = 7; Matrix transform = 8; float opacity = 9; string key = 10; bool isStateGroup = 11; uint styleID = 12;
  Paint[] fillPaints = 13; Paint[] strokePaints = 14; float strokeWeight = 15; StrokeAlign strokeAlign = 16; float cornerRadius = 17;
  StackMode stackMode = 18; float stackSpacing = 19; float stackCounterSpacing = 20; float stackHorizontalPadding = 21;
  float stackVerticalPadding = 22; float stackPaddingRight = 23; float stackPaddingBottom = 24; StackSize stackPrimarySizing = 25;
  StackSize stackCounterSizing = 26; StackAlign stackPrimaryAlignItems = 27; StackAlign stackCounterAlignItems = 28;
  float stackChildPrimaryGrow = 29; StackAlign stackChildAlignSelf = 30; StackWrap stackWrap = 31;
  TextData textData = 32; FontName fontName = 33; float fontSize = 34; Number lineHeight = 35; TextAutoResize textAutoResize = 36;
  SymbolData symbolData = 37; ComponentPropDef[] componentPropDefs = 38; ComponentPropAssignment[] componentPropAssignments = 39;
  VariableDataMap parameterConsumptionMap = 40; VariableDataMap variableConsumptionMap = 41; GUIDPath guidPath = 42;
  uint64 editedAt = 43; int64 order = 44; int level = 45; byte flag = 46;
}
message Message { NodeChange[] nodeChanges = 1; }
`)
export const kiwi = compileSchema(schema)
export const packedSchema = encodeBinarySchema(schema)

const id = (localID: number) => ({ sessionID: 1, localID })
const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const under = (parent: number, position: string) => ({ parentIndex: { guid: id(parent), position } })
const color = (r: number, g: number, b: number) => ({ r: r / 255, g: g / 255, b: b / 255, a: 1 })
const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: color(r, g, b), opacity: 1 }]
const primary = [
  { ...solid(47, 111, 237)[0], colorVar: { value: { alias: { assetRef: { key: 'primary' } } } } },
]
const words = (characters: string, style: string, fontSize: number, line: number) => ({
  type: 'TEXT',
  textData: { characters },
  fontName: { family: 'Inter', style, postscript: '' },
  fontSize,
  lineHeight: { value: line, units: 'PIXELS' },
  textAutoResize: 'WIDTH_AND_HEIGHT',
})
const button = {
  type: 'SYMBOL',
  size: { x: 83, y: 40 },
  cornerRadius: 8,
  stackMode: 'HORIZONTAL',
  stackSpacing: 8,
  stackHorizontalPadding: 16,
  stackVerticalPadding: 10,
  stackPaddingRight: 16,
  stackPaddingBottom: 10,
  stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
  stackPrimaryAlignItems: 'CENTER',
  stackCounterAlignItems: 'CENTER',
}
const label = (parent: number, own: number) => ({
  guid: id(own),
  ...under(parent, '!'),
  name: 'Label',
  ...words('Кнопка', 'Semi Bold', 14, 20),
  size: { x: 51, y: 20 },
  transform: at(16, 10),
  parameterConsumptionMap: {
    entries: [
      { variableField: 'TEXT_DATA', variableData: { value: { propRefValue: { defId: id(own + 100) } } } },
    ],
  },
})
const press = (own: number, position: string, symbol: number, characters: string) => ({
  ...button,
  guid: id(own),
  ...under(5, position),
  type: 'INSTANCE',
  name: 'Button',
  symbolData: { symbolID: id(symbol) },
  componentPropAssignments: [
    { defID: id(symbol + 101), varValue: { value: { textDataValue: { characters } } } },
  ],
})

/** A card with wrapped tags, two buttons made from one component and a hidden note. */
export const card = {
  nodeChanges: [
    { guid: id(0), type: 'DOCUMENT', name: 'Document' },
    { guid: id(1), ...under(0, '!'), type: 'CANVAS', name: 'Page 1' },
    { guid: id(2), ...under(0, '"'), type: 'CANVAS', name: 'Internal Only Canvas', internalOnly: true },
    { guid: id(9), ...under(2, '!'), type: 'VARIABLE', name: 'color/primary', key: 'primary' },
    {
      guid: id(3),
      ...under(1, '!'),
      type: 'FRAME',
      name: 'Route card',
      size: { x: 360, y: 200 },
      fillPaints: solid(255, 255, 255),
      stackMode: 'VERTICAL',
      stackSpacing: 12,
      stackHorizontalPadding: 16,
      stackVerticalPadding: 16,
      stackPaddingRight: 16,
      stackPaddingBottom: 16,
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'STACK_SPACING',
            variableData: { value: { alias: { assetRef: { key: 'space' } } } },
          },
        ],
      },
      editedAt: 1766424000000n,
      order: -5n,
      level: -3,
      flag: 7,
    },
    { guid: id(8), ...under(2, '"'), type: 'VARIABLE', name: 'space/md', key: 'space' },
    {
      guid: id(4),
      ...under(3, '"'),
      type: 'FRAME',
      name: 'Tags',
      size: { x: 328, y: 56 },
      stackMode: 'HORIZONTAL',
      stackWrap: 'WRAP',
      stackSpacing: 8,
      stackCounterSpacing: 4,
      stackPrimarySizing: 'FIXED',
      stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
      stackChildAlignSelf: 'STRETCH',
    },
    {
      guid: id(41),
      ...under(4, '!'),
      name: 'Лес',
      ...words('Лес', 'Regular', 12, 16),
      size: { x: 22, y: 16 },
      fillPaints: primary,
    },
    // Out of order on purpose: the position decides, not the place in the list.
    {
      guid: id(40),
      ...under(3, '!'),
      name: 'Description',
      ...words('Вдоль берега, 6 км', 'Regular', 14, 20),
      textData: {
        characters: 'Вдоль берега, 6 км',
        characterStyleIDs: [...Array(14).fill(0), 3, 3, 3, 3],
        styleOverrideTable: [{ styleID: 3, fontName: { family: 'Inter', style: 'Bold', postscript: '' } }],
      },
      textAutoResize: 'HEIGHT',
      size: { x: 328, y: 20 },
      stackChildAlignSelf: 'STRETCH',
      fillPaints: solid(107, 114, 128),
    },
    {
      guid: id(5),
      ...under(3, '#'),
      type: 'FRAME',
      name: 'Actions',
      size: { x: 328, y: 40 },
      stackMode: 'HORIZONTAL',
      stackSpacing: 8,
      stackPrimarySizing: 'FIXED',
      stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
      stackChildAlignSelf: 'STRETCH',
    },
    {
      ...press(50, '!', 20, 'Открыть маршрут'),
      size: { x: 208, y: 40 },
      stackChildPrimaryGrow: 1,
      fillPaints: primary,
    },
    {
      ...press(51, '"', 22, 'Сохранить'),
      size: { x: 112, y: 40 },
      cornerRadius: 20,
      strokePaints: primary,
      strokeWeight: 1,
      strokeAlign: 'INSIDE',
      symbolData: {
        symbolID: id(22),
        symbolOverrides: [
          { guidPath: { guids: [id(22)] }, cornerRadius: 20 },
          { guidPath: { guids: [id(23)] }, fontSize: 16 },
        ],
      },
    },
    {
      guid: id(6),
      ...under(3, '$'),
      name: 'Hidden note',
      ...words('Черновик, не показывать', 'Regular', 12, 16),
      size: { x: 100, y: 16 },
      visible: false,
    },
    {
      guid: id(19),
      ...under(2, '$'),
      type: 'FRAME',
      name: 'Button',
      isStateGroup: true,
      size: { x: 109, y: 116 },
      componentPropDefs: [{ id: id(119), name: 'Label' }],
    },
    {
      ...button,
      guid: id(20),
      ...under(19, '!'),
      name: 'Variant=Primary',
      fillPaints: primary,
      componentPropDefs: [{ id: id(121), parentPropDefId: id(119) }],
    },
    { ...label(20, 21), fillPaints: solid(255, 255, 255) },
    {
      ...button,
      guid: id(22),
      ...under(19, '"'),
      name: 'Variant=Secondary',
      strokePaints: primary,
      strokeWeight: 1,
      strokeAlign: 'INSIDE',
      componentPropDefs: [{ id: id(123), parentPropDefId: id(119) }],
    },
    { ...label(22, 23), fillPaints: primary },
  ],
}

/** A fragment the way Figma puts it on the clipboard as HTML. */
export function fragment(message: object, compress: 'zstd' | 'deflate' = 'zstd') {
  const chunks = [
    deflateRawSync(packedSchema),
    (compress === 'zstd' ? zstdCompressSync : deflateRawSync)(kiwi.encodeMessage(message)),
  ]
  const head = Buffer.alloc(12)
  head.write('fig-kiwi')
  head.writeUInt32LE(101, 8)
  const body = chunks.flatMap((chunk) => {
    const size = Buffer.alloc(4)
    size.writeUInt32LE(chunk.length)
    return [size, chunk]
  })
  const meta = Buffer.from(JSON.stringify({ fileKey: 'example', dataType: 'scene' })).toString('base64')
  const data = Buffer.concat([head, ...body]).toString('base64')
  return `<meta charset="utf-8"><span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span><span data-buffer="<!--(figma)${data}(/figma)-->"></span>`
}
