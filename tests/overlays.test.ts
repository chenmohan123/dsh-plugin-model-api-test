import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Draft, Library, Translate } from '../src/shared/types.ts'
import { defaults } from '../src/shared/defaults.ts'
import { savedDraft } from '../src/shared/jobs.ts'
import { prepareSave } from '../src/client/save.ts'
import { edit } from '../src/client/state.ts'
import {
  detailResult,
  knownMetadata,
  savedMetadata,
  defaultPreference,
  modelAction,
  modelDetails,
  afterModelEdit,
  removalLabel,
} from '../src/client/overlays.ts'

const zh: Translate = (z) => z
const en: Translate = (_, e) => e

test('a sparse provider response shows one title, API and a grouped context, with eight missing details', () => {
  const info = modelDetails({ id: 'vendor/model', name: 'vendor/model', source: 'api', context: 409600 }, zh)
  assert.equal(info.title, 'vendor/model')
  assert.equal(info.subtitle, undefined)
  assert.deepEqual(info.known, [
    ['来源', 'API'],
    ['服务端上下文窗口', '409,600'],
  ])
  assert.equal(info.missing.length, 8)
  assert.ok(info.missing.includes('价格'))
})

test('no, zero and prices are known, while blank values and empty effort lists are not', () => {
  const data = modelDetails(
    {
      id: 'm',
      name: ' Demo ',
      maxInput: 0,
      maxOutput: 16384,
      vision: false,
      tools: true,
      price: '$0.005 / 1K',
      efforts: [],
      source: '   ',
    },
    en,
  )
  assert.equal(data.title, 'Demo')
  assert.equal(data.subtitle, 'm')
  assert.deepEqual(data.known, [
    ['Max input', '0'],
    ['Max output', '16,384'],
    ['Images', 'No'],
    ['Tool calls', 'Yes'],
    ['Pricing', '$0.005 / 1K'],
  ])
  assert.deepEqual(data.missing, ['Source', 'Reasoning', 'Effort', 'Structured output'])
  const empty = modelDetails({ id: 'm', name: ' ', efforts: ['  '], price: ' ' }, en)
  assert.equal(empty.title, 'm')
  assert.equal(empty.known.length, 0)
  assert.equal(empty.missing.length, 9)
})

test('a complete model needs no disclosure and metadata can be presented without mutation', () => {
  const info = {
    id: 'item',
    name: 'Item',
    source: 'DSH',
    context: 8192,
    maxInput: 2048,
    maxOutput: 1024,
    vision: true,
    thinking: false,
    efforts: ['low', 'high'],
    tools: false,
    structured: true,
    price: 'Free',
  }
  const before = structuredClone(info)
  const view = modelDetails(info, zh)
  assert.deepEqual(view.missing, [])
  assert.equal(view.known.length, 10)
  assert.ok(view.known.some(([k, v]) => k === '思考档位' && v === 'low · high'))
  assert.deepEqual(info, before)
})

const lib: Library = {
  revision: 4,
  templates: [],
  defaultTemplate: 'builtin-json-ok',
  defaultModel: 'a',
  connections: [
    {
      id: 'one',
      name: 'Primary',
      protocol: 'chat',
      url: 'https://demo.test/v1',
      headers: {},
      hasKey: true,
      timeout: 80,
      recordVersion: 'c1',
    },
  ],
  models: [
    {
      id: 'a',
      name: 'Demo',
      model: 'item',
      connectionId: 'one',
      params: { stream: true, temperature: 0.4 },
      recordVersion: 'm1',
      note: 'saved',
    },
    { id: 'b', name: 'Demo', model: 'item', provider: 'office', params: { stream: true }, recordVersion: 'm2' },
  ],
}
const form: Draft = {
  ...defaults(),
  model: 'manual',
  url: 'https://other.test',
  user: 'unfinished user',
  system: 'private rules',
  key: 'local only',
  headers: { 'X-Session': 'private header' },
  images: [{ name: 'test', data: 'private image', size: 1 }],
  params: { stream: true, maxTokens: 33 },
}

test('an empty detail lookup cannot hide a later list match when the picker is dismissed', () => {
  const rows = [
    { id: 'MANUAL', context: 1 },
    { id: 'manual', source: 'api', context: 262144 },
  ]
  const empty = detailResult(undefined, undefined)
  assert.equal(knownMetadata(form, lib, empty, [], []), undefined)
  const listed = knownMetadata(form, lib, empty, rows, [])
  assert.equal(listed?.context, 262144)
  const next = detailResult(listed, { id: 'manual', source: 'api', vision: false })
  const view = modelDetails(next.info!, zh, next.status, next.cached)
  assert.equal(view.known[1][2]?.label, '缓存')
  assert.equal(knownMetadata(form, lib, { status: 'failed' }, rows, [])?.context, 262144)
  assert.equal(
    knownMetadata(form, lib, { status: 'failed', info: { id: 'manual' } }, rows, [])?.context,
    262144,
  )
  const current = detailResult(listed, { id: 'manual', source: 'api', context: 4096 })
  assert.equal(knownMetadata(form, lib, current, rows, [])?.context, 4096)
})

test('an old ID-only record never claims previous details when the lookup returns nothing', () => {
  const result = detailResult({ id: 'm' }, undefined)
  assert.equal(result.status, 'missing')
  assert.equal(result.info, undefined)
  for (const status of ['loading', 'failed', 'missing'] as const) {
    assert.equal(modelDetails({ id: 'm', source: 'api' }, zh, status).known.length, 0)
  }
  assert.equal(detailResult({ id: 'm', tools: false }, undefined).status, 'previous')
})

test('a catalog match shows its source and architecture length without claiming a context window', () => {
  const found = { id: 'item', source: 'catalog', maxPositionEmbeddings: 131072 }
  const data = detailResult(undefined, found)
  const view = modelDetails(found, zh, data.status)
  assert.deepEqual(view.known, [
    ['来源', '模型列表'],
    ['位置编码长度（非上下文上限）', '131,072', { label: '列表', hint: '本次从模型列表获取。' }],
  ])
  assert.equal(view.server, undefined)
  assert.equal(view.notice, undefined)
  assert.equal(modelDetails(found, en, data.status).known[0][1], 'Model list')
})

test('partial catalog metadata fills gaps from this model, without erasing explicit false or saved context', () => {
  const old = { id: 'item', source: '手填', context: 32768, vision: true, tools: true }
  const fresh = { id: 'item', source: 'catalog', context: undefined, vision: false, maxOutput: 4096 }
  const current = detailResult(old, fresh)
  assert.equal(current.info?.localContext, 32768)
  assert.equal(current.info?.context, undefined)
  assert.equal(current.info?.maxOutput, 4096)
  assert.equal(current.info?.vision, false)
  assert.equal(current.info?.tools, true)
  assert.equal(old.vision, true)
  const view = modelDetails(current.info!, zh, current.status, current.cached)
  assert.equal(view.known[0][1], '模型列表')
  assert.deepEqual(
    view.known.map(([label, , badge]) => [label, badge?.label]),
    [
      ['来源', undefined],
      ['最大输出', '列表'],
      ['图片', '列表'],
      ['工具调用', '缓存'],
    ],
  )
  assert.equal(view.notice, undefined)
  assert.equal(detailResult(old, { ...fresh, context: 8192 }).info?.context, 8192)
  assert.equal(detailResult({ ...old, id: 'other' }, fresh).info?.tools, undefined)
})

test('a cached name or hidden provider does not label a live context as cached', () => {
  const prior = { id: 'vendor/model', name: 'Display', provider: 'office', context: 262144, source: 'api' }
  const fresh = { id: 'vendor/model', context: 262144, source: 'api' }
  const result = detailResult(prior, fresh)
  const view = modelDetails(result.info!, zh, result.status, result.cached)
  assert.deepEqual(view.known, [
    ['来源', 'API'],
    ['服务端上下文窗口', '262,144'],
  ])
  assert.equal(view.titleBadge?.label, '缓存')
  assert.equal(view.title, 'Display')
  const other = detailResult({ ...prior, name: prior.id }, fresh)
  assert.equal(modelDetails(other.info!, zh, other.status, other.cached).titleBadge, undefined)
})

test('live values override provenance even if equal, zero or explicitly false; further omissions are cached', () => {
  const old = { id: 'x', context: 262144, source: 'Manual', vision: true, tools: false }
  const first = detailResult(old, { id: 'x', source: 'api', vision: false, maxInput: 0 })
  const view = modelDetails(first.info!, en, first.status, first.cached)
  assert.deepEqual(
    view.known.map(([label, value, badge]) => [label, value, badge?.label]),
    [
      ['Source', 'API', undefined],
      ['Max input', '0', undefined],
      ['Images', 'No', undefined],
      ['Tool calls', 'No', 'Cached'],
    ],
  )
  const second = detailResult(first.info, { id: 'x', source: 'api', context: 262144 })
  assert.equal(first.info?.localContext, 262144)
  assert.equal(second.info?.localContext, 262144)
  const again = modelDetails(second.info!, zh, second.status, second.cached)
  assert.equal(again.known[1][2], undefined)
  assert.equal(again.known[2][2]?.label, '缓存')
  assert.equal(again.known[3][2]?.label, '缓存')
  assert.equal(second.info?.manualContext, undefined)
  const third = detailResult(second.info, { id: 'x', source: 'catalog', tools: true })
  const list = modelDetails(third.info!, zh, third.status, third.cached)
  assert.equal(list.known[1][2]?.label, '缓存')
  assert.equal(list.known.at(-1)?.[2]?.label, '列表')
})

test('loading, failed and unavailable refreshes never present earlier API or list fields as current', () => {
  for (const status of ['loading', 'failed', 'previous'] as const) {
    for (const source of ['api', 'catalog', 'DSH']) {
      const current = modelDetails(
        { id: 'm', source, context: 4096, vision: false, manualContext: true },
        zh,
        status,
      )
      assert.equal(current.known[0][1], '已有资料')
      assert.equal(current.server, undefined)
      assert.equal(current.local, 4096)
      assert.equal(current.known[1][2]?.label, '缓存')
      assert.ok(current.known[1][2]?.hint)
    }
  }
})

test('a fresh DSH lookup labels only inherited values, including effort lists and prices', () => {
  const old = { id: 'x', context: 16384, efforts: ['high'], price: '$1', source: 'DSH' }
  const lookup = detailResult(old, { id: 'x', source: 'DSH', context: 32768, vision: false })
  const view = modelDetails(lookup.info!, en, lookup.status, lookup.cached)
  assert.deepEqual(
    view.known.map((row) => [row[0], row[2]?.label]),
    [
      ['Source', undefined],
      ['Server context window', undefined],
      ['Images', undefined],
      ['Effort', 'Cached'],
      ['Pricing', 'Cached'],
    ],
  )
  assert.equal(view.known[0][1], 'DSH')
  assert.equal(view.missing.includes('Max output'), true)
})

test('a new negative capability never inherits incompatible effort levels from an older record', () => {
  const result = detailResult(
    { id: 'model', thinking: true, efforts: ['low', 'high'] },
    { id: 'model', source: 'catalog', thinking: false },
  )
  assert.equal(result.info?.thinking, false)
  assert.equal(result.info?.efforts, undefined)
})

test('missing details keep known values, explain the distinction from inference and never suggest re-entering the ID', () => {
  const previous = { id: 'item', context: 65536, source: 'api' }
  const cached = detailResult(previous, undefined)
  assert.deepEqual(cached.info, previous)
  const view = modelDetails(cached.info!, zh, cached.status)
  assert.match(view.known[0][1], /已有资料/)
  assert.equal(view.known[1][1], '65,536')
  assert.match(view.notice!, /测试结果/)
  assert.doesNotMatch(view.notice!, /手动填写|失败|成功/)
  const missing = detailResult(undefined, undefined)
  assert.equal(missing.info, undefined)
  const empty = modelDetails({ id: 'item' }, en, missing.status)
  assert.match(empty.notice!, /metadata/i)
  assert.equal(empty.known.length, 0)
  assert.doesNotMatch(empty.notice!, /manually|successful|failed/i)
  const after = modelDetails(previous, zh, detailResult(previous, previous).status)
  assert.equal(after.notice, undefined)
  assert.equal(after.known[0][1], 'API')
})

test('saved metadata never crosses a changed endpoint, catalog, protocol, provider or different model ID', () => {
  const db = {
    ...lib,
    models: lib.models.map((m) => ({ ...m, info: { id: m.model, context: m.id === 'a' ? 8192 : 16384 } })),
  }
  const direct = savedDraft(form, db, 'a'),
    managed = savedDraft(form, db, 'b')
  assert.equal(savedMetadata(direct, db)?.context, 8192)
  assert.equal(savedMetadata(managed, db)?.context, 16384)
  for (const patch of [
    { url: 'https://other.test' },
    { listUrl: 'https://other.test/models' },
    { protocol: 'responses' as const },
    { connectionId: 'other' },
    { model: 'ITEM' },
  ]) {
    assert.equal(savedMetadata({ ...direct, ...patch }, db), undefined)
  }
  assert.equal(savedMetadata({ ...managed, provider: 'different' }, db), undefined)
  assert.equal(
    savedMetadata(direct, { ...db, models: [{ ...db.models[0], info: { id: 'another', context: 4096 } }] }),
    undefined,
  )
})

test('metadata is tenant-specific but insensitive to header order, casing and timeout', () => {
  const db = {
    ...lib,
    connections: lib.connections.map((c) => ({ ...c, headers: { 'X-Tenant': 'blue', 'X-Project': 'one' } })),
    models: lib.models.map((m) => ({ ...m, info: { id: m.model, context: 8192 } })),
  }
  const d = savedDraft(form, db, 'a')
  assert.equal(savedMetadata({ ...d, headers: { ...d.headers, 'X-Tenant': 'green' } }, db), undefined)
  assert.equal(savedMetadata({ ...d, headers: { 'X-Project': 'one' } }, db), undefined)
  assert.equal(
    savedMetadata({ ...d, timeout: 16, headers: { 'x-project': 'one', 'x-tenant': 'blue' } }, db)?.context,
    8192,
  )
})

test('a failed refresh labels older values as previous without hiding the separate query error', () => {
  const info = { id: 'item', source: 'catalog', context: 8192 }
  const view = modelDetails(info, zh, 'failed')
  assert.equal(view.known[0][1], '已有资料')
  assert.equal(view.known[1][1], '8,192')
  assert.equal(view.notice, undefined)
  assert.equal(modelDetails(info, en, 'failed').known[0][1], 'Previous metadata')
})

test('Use switches target while retaining prompts and images, without retaining unrelated connection data', () => {
  const use = modelAction(form, lib, 'a', 'use')
  assert.equal(use.draft.modelId, 'a')
  assert.equal(use.draft.user, form.user)
  assert.equal(use.draft.system, form.system)
  assert.equal(use.draft.images, form.images)
  assert.equal(use.draft.key, '')
  assert.equal(use.draft.url, 'https://demo.test/v1')
})

test('editing or duplicating starts from the selected record, never the active test or an unrelated key', () => {
  const original = structuredClone(form)
  for (const kind of ['edit', 'duplicate'] as const) {
    const operation = modelAction(form, lib, 'a', kind)
    assert.doesNotMatch(JSON.stringify(operation), /unfinished user|private|local only|other\.test/)
    assert.equal(operation.draft.modelVersion, 'm1')
    assert.equal(operation.draft.params.temperature, 0.4)
    const { action } = prepareSave(lib, operation.draft, {
      copy: operation.kind === 'duplicate',
      separate: false,
      name: 'Adjusted',
      connectionName: 'Primary',
      note: 'saved',
      context: '',
      credential: 'keep',
    })
    assert.equal(action.draft.modelId, kind === 'duplicate' ? undefined : 'a')
    assert.equal(action.draft.connectionId, 'one')
    assert.equal(action.remember, false)
    assert.equal(action.clearKey, false)
    assert.equal(modelAction(form, lib, 'b', kind).draft.provider, 'office')
  }
  assert.deepEqual(form, original)
})

test('a metadata edit of the selected model does not clear local edits or leave its saved version stale', () => {
  const current = { ...savedDraft(form, lib, 'a'), key: 'temporary', params: form.params }
  const next = {
    ...lib,
    revision: 5,
    models: lib.models.map((m) => (m.id === 'a' ? { ...m, name: 'Renamed', recordVersion: 'm3' } : m)),
  }
  const updated = afterModelEdit(current, next, 'a', false)
  assert.deepEqual(updated, { ...current, modelVersion: 'm3', revision: 5 })
  assert.deepEqual(afterModelEdit(form, next, 'a', false), form)
  const changed = {
    ...next,
    connections: next.connections.map((c) => ({ ...c, hasKey: false, recordVersion: 'c2' })),
  }
  const rebound = afterModelEdit(current, changed, 'a', false)
  assert.equal(rebound.key, '')
  assert.ok(!rebound.stored)
  assert.equal(rebound.user, form.user)
  assert.equal(rebound.images, form.images)
  assert.equal(afterModelEdit(current, next, 'b', false).modelId, undefined)
})

for (const sourceId of ['a', 'peer']) {
  test(`forgetting credentials from ${sourceId} keeps the active test destination and clears private values`, () => {
    const current = edit(savedDraft(form, lib, 'a'), {
      url: 'https://testing.example/v1',
      protocol: 'responses',
      timeout: 22,
      params: form.params,
    })
    const draft = edit(current, {
      key: 'temporary-key',
      headers: { Authorization: 'Bearer private', 'X-Trace': 'temporary-key', 'X-Region': 'lab' },
    })
    const updated = {
      ...lib,
      revision: 5,
      models: [...lib.models, { ...lib.models[0], id: 'peer', model: 'another' }],
      connections: lib.connections.map((c) => ({ ...c, hasKey: false, recordVersion: 'c2' })),
    }
    const next = afterModelEdit(draft, updated, sourceId, false)
    assert.equal(next.url, 'https://testing.example/v1')
    assert.equal(next.protocol, 'responses')
    assert.equal(next.timeout, 22)
    assert.equal(next.modelId, 'a')
    assert.equal(next.model, 'item')
    assert.equal(next.connectionVersion, 'c2')
    assert.equal(next.revision, 5)
    assert.equal(next.user, form.user)
    assert.equal(next.images, form.images)
    assert.equal(next.params, form.params)
    assert.equal(next.key, '')
    assert.equal(next.stored, false)
    assert.deepEqual(next.headers, { 'X-Region': 'lab' })
    assert.equal(afterModelEdit(draft, updated, undefined, false).connectionId, undefined)
  })
}

test('splitting the active model keeps the temporary route without carrying a key to the new connection', () => {
  const current = edit(savedDraft(form, lib, 'a'), { url: 'https://testing.example', timeout: 22 })
  const next = {
    ...lib,
    revision: 5,
    models: lib.models.map((m) => (m.id === 'a' ? { ...m, connectionId: 'new', recordVersion: 'm3' } : m)),
    connections: [
      ...lib.connections,
      { ...lib.connections[0], id: 'new', hasKey: false, recordVersion: 'new-c' },
    ],
  }
  const result = afterModelEdit({ ...current, key: 'temporary-key' }, next, 'a', false)
  assert.equal(result.url, 'https://testing.example')
  assert.equal(result.timeout, 22)
  assert.equal(result.modelVersion, 'm3')
  assert.equal(result.connectionId, 'new')
  assert.equal(result.connectionVersion, 'new-c')
  assert.equal(result.key, '')
  assert.equal(result.stored, false)
})

test('stars select, replace or clear only the requested default, preserving the other preference', () => {
  assert.deepEqual(defaultPreference(lib, 'b', 'model'), {
    op: 'defaults',
    revision: 4,
    model: 'b',
    template: 'builtin-json-ok',
  })
  assert.equal(defaultPreference(lib, 'a', 'model').model, undefined)
  assert.deepEqual(defaultPreference(lib, 'builtin-json-ok', 'template'), {
    op: 'defaults',
    revision: 4,
    model: 'a',
    template: undefined,
  })
})

test('delete confirmations disambiguate same-name models without showing full URLs or draft data', () => {
  assert.equal(removalLabel(lib, 'models', 'a'), 'Demo · Primary')
  assert.equal(removalLabel(lib, 'models', 'b'), 'Demo · DSH · office')
  assert.equal(removalLabel(lib, 'connections', 'one'), 'Primary')
  const labels = {
    ...lib,
    connections: lib.connections.map((c) => ({ ...c, name: 'https://demo.test/private?key=hidden' })),
  }
  assert.doesNotMatch(removalLabel(labels, 'models', 'a'), /hidden|private/)
})
