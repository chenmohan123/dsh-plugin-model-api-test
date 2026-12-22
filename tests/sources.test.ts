import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Library, SavedConnection, SavedModel } from '../src/shared/types.ts'
import { defaults } from '../src/shared/defaults.ts'
import { connectionDraft, savedDraft } from '../src/shared/jobs.ts'
import { resolveTarget, sendShortcut } from '../src/client/state.ts'
import { filterGroups, modelGroups, treeEnterTarget, treeKey } from '../src/client/consoleState.ts'
import {
  connectionLabel,
  currentSource,
  modelHeading,
  modelLabel,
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
  const rows = pickerOptions(shared, []).filter((item) => item.group === 'saved')
  assert.equal(new Set(rows.map((r) => r.name)).size, 3)
  assert.equal(
    filterGroups(
      modelGroups(shared, [], (zh) => zh),
      'other 开发环境',
    )[0].items[0].id,
    'm2',
  )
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

test('the grouped library searches by alias, connection and model ID without indexing hidden endpoint data', () => {
  const groups = modelGroups(library, catalog, (zh) => zh)
  assert.deepEqual(
    groups.map((g) => [g.label, g.items.map((m) => m.name)]),
    [
      ['开发环境', ['演示模型', '示例']],
      ['DSH · cloud', ['Demo']],
    ],
  )
  const matches = (query: string) => filterGroups(groups, query).flatMap((g) => g.items.map((item) => item.id))
  assert.deepEqual(matches('  开发   DEMO '), ['m1'])
  assert.deepEqual(matches('示例'), ['m2'])
  assert.deepEqual(matches('demo-v2'), ['m1', 'dsh:["cloud","demo-v2"]'])
  assert.deepEqual(matches('cloud'), ['dsh:["cloud","demo-v2"]'])
  assert.deepEqual(matches('private'), [])
  assert.deepEqual(matches('   '), ['m1', 'm2', 'dsh:["cloud","demo-v2"]'])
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
  const options = pickerOptions({ ...lib, connections, models }, [])
  assert.equal(options.length, 100)
  assert.equal(options.at(-1)?.source, 'API · one.example:8443 #100')
  assert.ok(reads <= 5 * connections.length, `read ${reads} names for ${connections.length} connections`)
})

test('picker distinguishes a new model on a shared connection from a temporary connection and both DSH routes', () => {
  const temporary = defaults()
  const draft = connectionDraft(temporary, library, connection)
  assert.equal(currentSource(temporary, library).id, '')
  assert.deepEqual(currentSource(draft, library), { id: undefined, source: '开发环境' })
  assert.deepEqual(currentSource(savedDraft(draft, library, 'm1'), library), {
    id: 'm1',
    source: '开发环境',
  })
  const managed = resolveTarget('dsh:["cloud","demo-v2"]', draft, library, catalog)
  assert.deepEqual(currentSource(managed, library), {
    id: 'dsh:["cloud","demo-v2"]',
    source: 'DSH · cloud',
  })
  assert.equal(currentSource({ ...managed, modelId: 'saved-route' }, library).id, 'saved-route')
})

test('the active source does not enumerate sibling models to display a connection', () => {
  const draft = savedDraft(defaults(), library, 'm1')
  const snapshot = {
    ...library,
    get models(): SavedModel[] {
      throw Error('unexpected model scan')
    },
  }
  assert.deepEqual(currentSource(draft, snapshot), { id: 'm1', source: '开发环境' })
})

test('the header keeps the active identity for saved, DSH, temporary and shared drafts without another options list', () => {
  const zh = (z: string) => z
  const temp = defaults()
  assert.equal(modelHeading(temp, library, catalog, zh).name, '临时连接')
  assert.equal(modelHeading({ ...temp, model: 'custom' }, library, catalog, zh).name, 'custom')
  const shared = connectionDraft(temp, library, connection)
  assert.equal(modelHeading(shared, library, catalog, zh).name, '共享连接 · 新模型')
  const preset = modelHeading(savedDraft(shared, library, 'm1'), library, catalog, zh)
  assert.equal(preset.name, '演示模型')
  assert.equal(preset.source, '开发环境')
  const managed = modelHeading(
    resolveTarget('dsh:["cloud","demo-v2"]', shared, library, catalog),
    library,
    catalog,
    zh,
  )
  assert.equal(managed.name, 'Demo')
  assert.equal(managed.source, 'DSH · cloud')
  assert.doesNotMatch(
    JSON.stringify([
      managed,
      preset,
      modelHeading({ ...temp, model: 'Bearer private-token' }, library, catalog, zh),
    ]),
    /private|password|Bearer/,
  )
})

test('library keys preserve IME and prevent modified or repeated Enter from choosing a model', () => {
  const enter = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false, repeat: false }
  assert.equal(treeKey(enter, true, false), 'select')
  assert.equal(treeKey(enter, true, true), 'select')
  assert.equal(treeKey(enter, false, false), undefined)
  assert.equal(treeKey({ ...enter, isComposing: true }, true, true), undefined)
  assert.equal(treeKey({ ...enter, repeat: true }, true, true), 'block')
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
    const event = { ...enter, ...modifier, defaultPrevented: false }
    assert.equal(treeKey(event, true, false), 'block')
    assert.equal(treeKey(event, false, true), 'block')
    assert.equal(sendShortcut(event, true), false)
    assert.equal(sendShortcut(event, false), true)
  }
  assert.equal(treeKey({ ...enter, key: 'Escape' }, true, true), 'clear')
  assert.equal(treeKey({ ...enter, key: 'Escape' }, true, false), undefined)
  assert.equal(treeKey({ ...enter, key: 'ArrowDown' }, true, true), 'next')
  assert.equal(treeKey({ ...enter, key: 'ArrowUp' }, false, true), 'previous')
  assert.equal(treeKey({ ...enter, key: 'Tab' }, true, true), undefined)
})

test('Enter keeps the visible active model when search is empty and chooses a filtered first match otherwise', () => {
  assert.equal(treeEnterTarget(false, false, 'm2', 'm1'), 'm2')
  assert.equal(treeEnterTarget(false, false, undefined, 'm1'), undefined)
  assert.equal(treeEnterTarget(false, true, 'm2', 'm1'), 'm1')
  assert.equal(treeEnterTarget(false, true, undefined, undefined), undefined)
  assert.equal(treeEnterTarget(true, false, 'm2', 'm1'), 'm1')
})

test('the library keeps manual entry separate from the searchable saved and managed rows', () => {
  const rows = pickerOptions(library, catalog)
  assert.deepEqual(
    rows.map((item) => item.id),
    ['m1', 'm2', 'dsh:["cloud","demo-v2"]'],
  )
  assert.deepEqual(
    pickerOptions(lib, []).map((item) => item.id),
    ['m1'],
  )
})
