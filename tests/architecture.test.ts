import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import test from 'node:test'
import ts from 'typescript'

// A new edge here is a design decision: does the imported directory really own what is needed?
const allowed: Record<string, string[]> = {
  model: [],
  locale: [],
  service: ['model'],
  speech: [],
  voice: ['locale', 'model', 'speech'],
  layers: ['model'],
  edits: ['model'],
  ui: ['editor', 'inspect', 'layers', 'locale', 'model', 'voice'],
  inspect: ['editor', 'locale', 'model'],
  pick: ['editor', 'inspect', 'model', 'ui'],
  studio: ['locale', 'model', 'ui', 'voice'],
  figma: ['model'],
  bridge: ['editor', 'figma', 'locale', 'model', 'ui', 'voice'],
  editor: ['bridge', 'edits', 'inspect', 'locale', 'model', 'pick', 'studio', 'ui', 'voice'],
}

test('directories import only the ones they may depend on, without circular imports', () => {
  const graph = new Map<string, string[]>()
  for (const name of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue
    const file = name.replaceAll('\\', '/')
    const dependencies: string[] = []
    const layer = file.split('/')[0]
    for (const { fileName } of ts.preProcessFile(readFileSync('src/' + file, 'utf8')).importedFiles) {
      if (fileName.startsWith('node:')) assert.equal(layer, 'service', file + ' imports ' + fileName)
      const target = fileName.startsWith('.')
        ? posix.join(posix.dirname(file), fileName)
        : fileName.startsWith('#src/')
          ? fileName.slice(5)
          : undefined
      if (!target) continue
      const next = target.split('/')[0]
      const edge = file + ' imports ' + target
      assert.ok(next === layer || allowed[layer]?.includes(next), edge)
      dependencies.push(target)
    }
    graph.set(file, dependencies)
  }
  const done = new Set<string>()
  function visit(file: string, parents: string[]) {
    if (done.has(file)) return
    const chain = [...parents, file]
    assert.ok(!parents.includes(file), chain.join(' -> '))
    const deps = graph.get(file)
    assert.ok(deps, chain.join(' -> '))
    for (const target of deps) visit(target, chain)
    done.add(file)
  }
  for (const file of graph.keys()) visit(file, [])
})
