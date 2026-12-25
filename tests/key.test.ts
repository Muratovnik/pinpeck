import test from 'node:test'
import assert from 'node:assert/strict'
import { selector } from '#src/inspect/index.ts'

test('a selector starts from an id the page chose, not from one a framework numbered', (t) => {
  let found: Element[] = []
  Object.assign(globalThis, { CSS: { escape: (value: string) => value } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'CSS')
  })
  const button = (id: string) =>
    ({
      localName: 'button',
      parentElement: null,
      ownerDocument: { querySelectorAll: () => found },
      getAttribute: (name: string) => (name === 'id' ? id : null),
    }) as unknown as Element
  const start = (id: string) => {
    const el = button(id)
    found = [el]
    return selector(el)
  }
  const generated = [
    'radix-:r1:',
    'radix-12',
    '_r_1_',
    'base-ui-_r_1h_',
    '«r3»',
    ':R1a:',
    'mui-412',
    'headlessui-menu-button-7',
    'react-aria-31',
    'rc-tabs-0-tab-1',
    'cdk-overlay-3',
    'mat-input-0',
    'el-id-1024-5',
    'ember42',
    'v-0-1',
  ]
  for (const id of generated) assert.equal(start(id), 'button', id)
  for (const id of ['save', 'step-2', 'radix-docs', 'rc-notes', 'v2', 'material-3', 'hero_r'])
    assert.equal(start(id), '#' + id)
})
