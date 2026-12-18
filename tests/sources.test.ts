import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Library, SavedConnection, SavedModel } from '../src/shared/types.ts'
import { defaults } from '../src/shared/defaults.ts'
import { connectionDraft, savedDraft } from '../src/shared/jobs.ts'
import { resolveTarget, sendShortcut } from '../src/client/state.ts'
import {
  connectionLabel,
  currentSource,
  filterOptions,
  modelLabel,
  moveCursor,
  pickerKey,
  pickerOptions,
  sourceLabel,
} from '../src/client/sources.ts'

const connection: SavedConnection = {
  id: 'c1',
  name: '开发环境',
  protocol: 'chat',
  url: 'https://user:password@one.example:8443/private-path?key=private-query#fragment',
  timeout: 120,
  headers: {},
  hasKey: true,
}
const saved: SavedModel = {
  id: 'm1',
  name: '演示模型',
  model: 'demo-v2',
  connectionId: connection.id,
  params: { stream: true },
}
const lib: Library = { revision: 1, connections: [connection], models: [saved], templates: [] }

test('source and model labels resolve the saved connection, a managed route or a removed connection', () => {
  assert.equal(connectionLabel(connection, lib), '开发环境')
  assert.equal(sourceLabel(saved, lib), '开发环境')
  assert.equal(modelLabel(saved, lib), '演示模型 · 开发环境')
  const managed = { ...saved, provider: 'cloud', connectionId: undefined }
  assert.equal(sourceLabel(managed, lib), 'DSH · cloud')
  assert.equal(modelLabel(managed, lib), '演示模型 · DSH · cloud')
  const missing = { ...saved, connectionId: 'gone' }
  assert.equal(sourceLabel(missing, lib), '')
  assert.equal(modelLabel(missing, lib), '演示模型')
})

test('saved presets with the same name and source stay distinct in comparisons, results and the picker', () => {
  const models = [saved, { ...saved, id: 'm2', model: 'other' }, { ...saved, id: 'm3' }]
  const shared = { ...lib, models }
  assert.deepEqual(
    models.map((m) => modelLabel(m, shared)),
    ['演示模型 · demo-v2 #1 · 开发环境', '演示模型 · other · 开发环境', '演示模型 · demo-v2 #2 · 开发环境'],
  )
  const rows = pickerOptions(shared, [], (zh) => zh).filter((item) => item.group === 'saved')
  assert.equal(new Set(rows.map((r) => r.name)).size, 3)
  assert.equal(filterOptions(rows, 'other 开发环境')[0].id, 'm2')
  const routes = models.map((m) => ({ ...m, connectionId: undefined, provider: 'cloud' }))
  const managed = { ...lib, models: routes }
  assert.equal(modelLabel(routes[1], managed), '演示模型 · other · DSH · cloud')
})

test('duplicate connection names use only the HTTP host and number identical hosts consistently', () => {
  const connections = [
    connection,
    { ...connection, id: 'c2', url: 'https://two.example/api' },
    { ...connection, id: 'c3', url: 'https://one.example:8443/another-path' },
    { ...connection, id: 'c4', url: 'invalid/private-path' },
  ]
  const library = { ...lib, connections }
  assert.deepEqual(
    connections.map((c) => connectionLabel(c, library)),
    [
      '开发环境 · one.example:8443 #1',
      '开发环境 · two.example',
      '开发环境 · one.example:8443 #2',
      '开发环境 #4',
    ],
  )
  assert.equal(sourceLabel(saved, library), '开发环境 · one.example:8443 #1')
  assert.equal(
    modelLabel({ ...saved, connectionId: 'c3' }, library),
    '演示模型 · 开发环境 · one.example:8443 #2',
  )
})

test('host-based default names remain distinguishable if another endpoint has no usable host', () => {
  const base = { ...connection, name: 'one.example:8443' }
  const connections = [{ ...base, id: 'old', url: 'invalid' }, base, { ...base, id: 'duplicate' }]
  const labels = connections.map((c) => connectionLabel(c, { ...lib, connections }))
  assert.equal(new Set(labels).size, connections.length)
})

test('labels never echo credentials or full addresses pasted into display fields', () => {
  const pasted = { ...connection, name: connection.url }
  const library = { ...lib, connections: [pasted] }
  assert.equal(sourceLabel(saved, library), 'one.example:8443')
  const unsafe = [
    'sk-privateValue123',
    'Bearer private-value',
    'demo token=private',
    `demo ${connection.url}`,
    'https://test.sk-privateValue123.example/v1',
    '//user:password@proxy.example/v1',
  ]
  for (const name of unsafe) {
    const renamed = { ...connection, name }
    const labels = [
      modelLabel({ ...saved, name }, lib),
      sourceLabel({ ...saved, provider: name, connectionId: undefined }, lib),
      connectionLabel(renamed, { ...lib, connections: [renamed] }),
    ]
    for (const text of labels) assert.doesNotMatch(text, /private|password|fragment|:\/\//i)
  }
})

test('refreshed connections reuse model IDs without keeping old labels or duplicate numbers', () => {
  const other = { ...connection, id: 'other' }
  const snapshot = { ...lib, connections: [connection, other] }
  assert.equal(sourceLabel(saved, snapshot), '开发环境 · one.example:8443 #1')
  snapshot.connections = [{ ...connection, name: '新环境' }, other]
  assert.equal(sourceLabel(saved, snapshot), '新环境')
  assert.equal(connectionLabel(other, snapshot), '开发环境')
})

const catalog = [{ id: 'demo-v2', name: 'Demo', provider: 'cloud' }]
const library = {
  ...lib,
  defaultModel: saved.id,
  models: [saved, { ...saved, id: 'm2', name: '示例', model: 'other' }],
}

test('picker groups and searches by alias, connection and model ID without indexing hidden endpoint data', () => {
  const options = pickerOptions(library, catalog, (zh) => zh)
  assert.deepEqual(
    options.map(({ group, name, source }) => [group, name, source]),
    [
      ['temporary', '临时连接', ''],
      ['saved', '演示模型', '开发环境'],
      ['saved', '示例', '开发环境'],
      ['dsh', 'Demo', 'DSH · cloud'],
    ],
  )
  const matches = (query: string) => filterOptions(options, query).map((item) => item.id)
  assert.deepEqual(matches('  开发   DEMO '), ['m1'])
  assert.deepEqual(matches('示例'), ['m2'])
  assert.deepEqual(matches('demo-v2'), ['m1', 'dsh:["cloud","demo-v2"]'])
  assert.deepEqual(matches('cloud'), ['dsh:["cloud","demo-v2"]'])
  assert.deepEqual(matches('private'), [])
  assert.deepEqual(matches('   '), ['', 'm1', 'm2', 'dsh:["cloud","demo-v2"]'])
})

test('long pickers resolve duplicate connections without rescanning the full library per model', () => {
  let reads = 0
  const connections = Array.from({ length: 100 }, (_, i) => ({
    ...connection,
    id: `c${i}`,
    get name() {
      reads++
      return 'API'
    },
  }))
  const models = connections.map((c, i) => ({ ...saved, id: `m${i}`, connectionId: c.id }))
  const options = pickerOptions({ ...lib, connections, models }, [], (_, en) => en)
  assert.equal(options[0].name, 'Temporary connection')
  assert.equal(options.at(-1)?.source, 'API · one.example:8443 #100')
  assert.ok(reads <= 5 * connections.length, `read ${reads} names for ${connections.length} connections`)
})

test('picker distinguishes a new model on a shared connection from a temporary connection and both DSH routes', () => {
  const temporary = defaults()
  const draft = connectionDraft(temporary, library, connection)
  assert.equal(currentSource(temporary, library).id, '')
  assert.deepEqual(currentSource(draft, library), { id: undefined, source: '开发环境', count: 2 })
  assert.deepEqual(currentSource(savedDraft(draft, library, 'm1'), library), {
    id: 'm1',
    source: '开发环境',
    count: 2,
  })
  const managed = resolveTarget('dsh:["cloud","demo-v2"]', draft, library, catalog)
  assert.deepEqual(currentSource(managed, library), {
    id: 'dsh:["cloud","demo-v2"]',
    source: 'DSH · cloud',
    count: undefined,
  })
  assert.equal(currentSource({ ...managed, modelId: 'saved-route' }, library).id, 'saved-route')
})

test('picker keys preserve IME composition and only block panel shortcuts while open', () => {
  const enter = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false, repeat: false }
  assert.equal(pickerKey(enter, false), 'open')
  assert.equal(pickerKey(enter, true), 'select')
  assert.equal(pickerKey({ ...enter, isComposing: true }, true), undefined)
  assert.equal(pickerKey({ ...enter, repeat: true }, true), 'block')
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
    const event = { ...enter, ...modifier, defaultPrevented: false }
    assert.equal(pickerKey(event, true), 'block')
    assert.equal(pickerKey(event, false), undefined)
    assert.equal(sendShortcut(event, false), true)
  }
  assert.equal(pickerKey({ ...enter, key: 'Escape' }, true), 'close')
  assert.equal(pickerKey({ ...enter, key: 'ArrowDown' }, true), 'next')
  assert.equal(pickerKey({ ...enter, key: 'ArrowUp' }, true), 'previous')
  assert.equal(pickerKey({ ...enter, key: 'Tab' }, true), undefined)
})

test('keyboard movement wraps within filtered results and never selects a hidden option', () => {
  const options = pickerOptions(library, catalog, (zh) => zh)
  const matches = filterOptions(options, '开发')
  assert.equal(moveCursor(matches, 1, 'next'), 'm1')
  assert.equal(moveCursor(matches, 0, 'previous'), 'm2')
  assert.equal(moveCursor(options, 1, 'previous'), '')
  assert.equal(moveCursor([], 0, 'next'), undefined)
})
