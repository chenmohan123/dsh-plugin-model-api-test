import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'
import { savedDraft } from '../src/shared/jobs.ts'
import type { Draft, Library, Translate } from '../src/shared/types.ts'
import { dshId, resolveTarget, type Row } from '../src/client/state.ts'
import { contextBadge } from '../src/client/contextWindow.ts'
import { knownMetadata } from '../src/client/overlays.ts'
import { currentSource } from '../src/client/sources.ts'
import * as ui from '../src/client/consoleState.ts'

const t: Translate = (zh) => zh
const lib: Library = {
  revision: 8,
  templates: [],
  defaultModel: 'm1',
  connections: ['alpha', 'beta'].map((id) => ({
    id,
    name: '推理服务器',
    protocol: 'chat',
    url: `https://${id}.example/v1?region=private-value`,
    timeout: 120,
    headers: { 'X-Trace': 'private-header' },
    hasKey: true,
  })),
  models: [
    {
      id: 'm1',
      name: '通用',
      model: 'qwen3.8',
      connectionId: 'alpha',
      params: { stream: true, temperature: 0 },
    },
    { id: 'm2', name: '第二', model: 'qwen4', connectionId: 'alpha', params: { stream: true } },
    { id: 'm3', name: '通用', model: 'qwen3.8', connectionId: 'beta', params: { stream: true } },
    { id: 'm4', name: '云端', model: 'native', provider: 'cloud', params: { stream: true, temperature: 0 } },
  ],
}
const catalog = [
  { id: 'native', provider: 'cloud' },
  { id: 'other', provider: 'cloud' },
]
const route = dshId(catalog[0])
const current = savedDraft(defaults(), lib, 'm1')

test('quick mode offers a top switch only when the library is collapsed or narrow', () => {
  assert.deepEqual(ui.modelEntry('quick', false, false), {
    sidebar: true,
    header: undefined,
    library: 'models',
  })
  for (const [collapsed, narrow] of [
    [false, true],
    [true, false],
    [true, true],
  ]) {
    assert.deepEqual(ui.modelEntry('quick', collapsed, narrow), {
      sidebar: false,
      header: 'models',
      library: 'models',
    })
  }
})

test('the current form always opens a single picker independently of the compare or batch target list', () => {
  for (const mode of ['compare', 'batch'] as const) {
    for (const collapsed of [true, false])
      for (const narrow of [true, false]) {
        const entry = ui.modelEntry(mode, collapsed, narrow)
        assert.equal(entry.header, 'models')
        assert.equal(entry.library, 'targets')
        assert.equal(entry.sidebar, !collapsed && !narrow)
      }
  }
})

test('switching the current form does not silently consume an existing target or reset the same draft', () => {
  const targets = ['current', 'm2', route]
  assert.equal(ui.draftChoice('m2', 'm1', targets), 'duplicate')
  assert.equal(ui.draftChoice(route, 'm1', targets), 'duplicate')
  assert.equal(ui.draftChoice('m1', 'm1', targets), 'current')
  assert.equal(ui.draftChoice('', '', ['current']), 'current')
  assert.equal(ui.draftChoice('m3', 'm1', targets), 'switch')
  assert.deepEqual(ui.cleanTargets(targets, 'm3', lib, catalog), ['current', 'm2', route])
  assert.deepEqual(targets, ['current', 'm2', route])
})

test('switching A to B in Quick test preserves both A and B on return to Compare', () => {
  const compare = ui.enterMode({}, 'compare', current).compare!
  const selections = { compare: ui.selectTarget('compare', compare, 'm2', 'm1'), batch: ['m3', 'current'] }
  const after = ui.pinCurrentTargets(selections, 'quick', 'm1', 'm2')
  const b = resolveTarget('m2', current, lib, catalog)
  const restored = ui.enterMode(after, 'compare', b)
  assert.deepEqual(restored.compare, ['m1', 'm2'])
  assert.deepEqual(restored.batch, ['m3', 'm1'])
  assert.deepEqual(
    ui
      .cleanTargets(restored.compare!, 'm2', lib, catalog)
      .map((id) => resolveTarget(id, b, lib, catalog).modelId),
    ['m1', 'm2'],
  )
  assert.deepEqual(selections, { compare: ['current', 'm2'], batch: ['m3', 'current'] })
})

test('the active multi-mode keeps the form and unrelated checks, while the other mode keeps its DSH model', () => {
  const selections = { compare: ['current', 'm2'], batch: ['current', 'm3'] }
  assert.deepEqual(ui.pinCurrentTargets(selections, 'compare', route, 'm1'), {
    compare: ['current', 'm2'],
    batch: [route, 'm3'],
  })
  assert.deepEqual(ui.pinCurrentTargets(selections, 'batch', route, 'm2'), {
    compare: [route, 'm2'],
    batch: ['current', 'm3'],
  })
  assert.deepEqual(ui.pinCurrentTargets(selections, 'quick', route, route), selections)
  assert.deepEqual(ui.pinCurrentTargets({ compare: [] }, 'quick', 'm1', 'm2'), { compare: [] })
})

test('manual drafts are not pinned as models and an overlap is reported only where it actually occurs', () => {
  const selections = { compare: ['current', 'm2'], batch: ['current', 'm3'] }
  for (const previous of ['', undefined]) {
    const after = ui.pinCurrentTargets(selections, 'quick', previous, 'm2')
    assert.deepEqual(after, selections)
    assert.equal(ui.hasCurrentOverlap(after.compare!, 'm2'), true)
    assert.equal(ui.hasCurrentOverlap(after.batch!, 'm2'), false)
    assert.deepEqual(ui.cleanTargets(after.compare!, 'm2', lib, catalog), ['current'])
  }
  assert.equal(ui.hasCurrentOverlap(['m2'], 'm2'), false)
  assert.equal(ui.hasCurrentOverlap(['current', route], route), true)
  assert.equal(ui.hasCurrentOverlap(['current'], ''), false)
})

test('Direct API reselects an incomplete or populated manual draft, not a shared connection', () => {
  const active = { ...defaults(), url: 'https://demo.invalid', model: 'custom', key: 'test-only' }
  for (const d of [defaults(), active, { ...active, model: '' }, { ...active, url: '' }]) {
    assert.equal(ui.draftChoice('', currentSource(d, lib).id, ['current']), 'current')
  }
  for (const d of [
    current,
    { ...current, modelId: undefined },
    resolveTarget(route, defaults(), lib, catalog),
  ]) {
    assert.equal(ui.draftChoice('', currentSource(d, lib).id, ['current']), 'switch')
  }
})

test('console groups by connection identity and keeps saved route presets distinct from the host catalog', () => {
  const groups = ui.modelGroups(lib, catalog, t)
  assert.deepEqual(
    groups.map((g) => g.items.map((item) => item.id)),
    [['m1', 'm2'], ['m3'], ['m4'], [route, dshId(catalog[1])]],
  )
  assert.notEqual(groups[0].label, groups[1].label)
  assert.notEqual(groups[2].label, groups[3].label)
  assert.doesNotMatch(JSON.stringify(groups), /private-header|private-value|https?:\/\//)
  assert.deepEqual(ui.modelGroups({ ...lib, connections: [], models: [] }, [], t), [])
})

test('sidebar capacities distinguish duplicate names, local overrides, DSH and unknown windows', () => {
  const data = structuredClone(lib)
  data.models[0].info = { id: 'qwen3.8', context: 1048576, localContext: 262144 }
  data.models[1].info = { id: 'wrong', context: 1048576 }
  data.models[2].info = { id: 'qwen3.8', context: 131072 }
  data.models[3].info = { id: 'native', source: 'Manual', context: 65536 }
  const groups = ui.modelGroups(data, [{ ...catalog[0], context: 1048576 }, catalog[1]], t)
  const capacities = groups.flatMap((g) => g.items.map((m) => m.capacity?.text))
  assert.deepEqual(capacities, ['256K', undefined, '128K', '64K', '1M', undefined])
  assert.match(groups[0].items[0].capacity!.hint, /262,144.*手填/)
  assert.match(groups[1].items[0].capacity!.hint, /131,072.*缓存/)
  assert.doesNotMatch(JSON.stringify(groups), /private-header|private-value|https?:\/\//)
})

test('a saved DSH model has the same capacity before and after selection, even without saved metadata', () => {
  const data = structuredClone(lib)
  const preset = data.models[3]
  const directory = [
    { id: 'native', provider: 'other', context: 8192 },
    { id: 'native', provider: 'cloud', context: 1048576, source: 'DSH' },
    { id: 'qwen4', provider: 'cloud', context: 4096 },
  ]
  function checkCapacity(expected: string) {
    const rows = ui.modelGroups(data, directory, t).flatMap((group) => group.items)
    const before = rows.find((item) => item.id === preset.id)?.capacity
    const selected = savedDraft(defaults(), data, preset.id)
    const after = contextBadge(knownMetadata(selected, data, undefined, [], directory), t)
    assert.equal(before?.text, expected)
    assert.deepEqual(before, after)
    assert.equal(rows.find((item) => item.id === 'm2')?.capacity, undefined)
  }
  checkCapacity('1M')
  preset.info = { id: 'native', context: 65536 }
  checkCapacity('1M')
  preset.info = { ...preset.info, localContext: 262144 }
  checkCapacity('256K')
  preset.info = { id: 'native', source: '手填', context: 32768 }
  checkCapacity('32K')
})

test('filtered library matches alias, model ID and connection together without searching raw URLs', () => {
  const groups = ui.modelGroups(lib, catalog, t)
  assert.deepEqual(
    ui.filterGroups(groups, '通用  ALPHA  QWEN').flatMap((g) => g.items.map((m) => m.id)),
    ['m1'],
  )
  assert.equal(ui.filterGroups(groups, 'private-value').length, 0)
  assert.equal(ui.filterGroups(groups, 'cloud').length, 2)
  assert.equal(ui.filterGroups(groups, '  '), groups)
})

test('targets do not include a selected draft a second time, and retain external presets on retarget', () => {
  assert.deepEqual(ui.toggleTarget(['current'], 'm1', 'm1'), [])
  assert.deepEqual(ui.toggleTarget(['m1', 'm2'], 'current', 'm1'), ['current', 'm2'])
  assert.deepEqual(ui.toggleTarget(['current'], 'm3', 'm1'), ['current', 'm3'])
  assert.deepEqual(ui.cleanTargets(['current', 'm1', 'm1', 'm2', 'gone', route], 'm1', lib, catalog), [
    'current',
    'm2',
    route,
  ])
  assert.deepEqual(ui.cleanTargets(['m2', route], undefined, lib, []), ['m2'])
  assert.deepEqual(ui.cleanTargets(['current', route], route, lib, catalog), ['current'])
})

test('the final check catches equivalent saved and managed requests but permits intentional parameter comparisons', () => {
  const a = savedDraft(defaults(), lib, 'm4'),
    b = resolveTarget(route, defaults(), lib, catalog)
  assert.equal(ui.duplicateTarget([a, b]), true)
  assert.equal(ui.duplicateTarget([a, { ...b, params: { ...b.params, temperature: 0.7 } }]), false)
  const twin = { ...current, modelId: 'copy' }
  assert.equal(ui.duplicateTarget([current, twin]), true)
  assert.equal(ui.duplicateTarget([current, { ...twin, params: { stream: false } }]), false)
  assert.equal(ui.duplicateTarget([current, { ...twin, url: 'https://other.example/v1' }]), false)
  assert.equal(ui.duplicateTarget([current, { ...twin, connectionId: 'another', stored: true }]), false)
  assert.equal(ui.duplicateTarget([current, { ...twin, params: { temperature: 0, stream: true } }]), true)
})

test('quick and multi-target request counts use the real selection and valid batch limits', () => {
  assert.equal(ui.countCalls('quick', 0, 0), 1)
  assert.equal(ui.countCalls('compare', 1, 3), undefined)
  assert.equal(ui.countCalls('compare', 2, 3), 2)
  assert.equal(ui.countCalls('compare', 5, 3), undefined)
  assert.equal(ui.countCalls('batch', 2, 3), 6)
  assert.equal(ui.countCalls('batch', 2, 50), 100)
  assert.equal(ui.countCalls('batch', 3, 34), undefined)
  assert.equal(ui.countCalls('batch', 3, 0.5), undefined)
  assert.equal(ui.countCalls('batch', 0, 1), undefined)
})

test('changing mode or clearing one result keeps the other two snapshots and skips only jobs not started', () => {
  const pending = (id: string): Row => ({
    id,
    target: id,
    label: id,
    address: 'test',
    text: '',
    reasoning: '',
    events: '',
    managed: false,
    expectOK: false,
  })
  const first = { ...pending('a'), start: 1 }
  const a = ui.setRun({}, 'quick', { rows: [first], batch: false, signature: '1' })
  const b = ui.setRun(a, 'batch', { rows: [first, pending('b')], batch: true, signature: '2' })
  assert.deepEqual(b.quick, a.quick)
  assert.equal(a.batch, undefined)
  const changed = ui.skipPending(b.batch!.rows, 'b')
  assert.equal(changed[1].skipped, true)
  assert.equal(changed[0], first)
  assert.equal(b.batch!.rows[1].skipped, undefined)
  assert.equal(ui.skipPending(b.batch!.rows)[0].skipped, undefined)
  const cleared = ui.setRun(b, 'quick', undefined)
  assert.equal(cleared.quick, undefined)
  assert.equal(cleared.batch, b.batch)
})

test('new manual drafts carry prompt content and photos but never saved keys, headers or target IDs', () => {
  const filled: Draft = {
    ...current,
    key: 'private',
    user: '请描述图片',
    system: '示例',
    userMode: 'json',
    images: [{ data: 'blob', name: 'photo', size: 10 }],
  }
  const manual = ui.manualDraft(filled)
  assert.equal(manual.user, filled.user)
  assert.equal(manual.system, filled.system)
  assert.equal(manual.userMode, 'json')
  assert.deepEqual(manual.images, filled.images)
  assert.equal(manual.key, '')
  assert.deepEqual(manual.headers, {})
  assert.equal(manual.url, '')
  assert.equal(manual.connectionId, undefined)
  assert.equal(manual.modelId, undefined)
})

test('the selected connection is shown once in the target strip, including when the draft is empty', () => {
  const groups = ui.modelGroups(lib, catalog, t)
  const selected = ui.targetLabels(['current', 'm2', route], groups, current, t)
  assert.deepEqual(
    selected.map((x) => x.id),
    ['current', 'm2', route],
  )
  assert.match(selected[0].label, /通用/)
  assert.match(selected[0].label, /alpha\.example/)
  assert.match(selected[1].label, /第二/)
  assert.match(selected[2].label, /cloud/)
  assert.doesNotMatch(JSON.stringify(selected), /private-value|private-header/)
  assert.match(ui.targetLabels(['current'], groups, defaults(), t)[0].label, /手填/)
})

test('multiple selection respects the compare cap while allowing removal and a larger batch', () => {
  const ids = ['m1', 'm2', 'm3', 'm4']
  assert.equal(ui.selectTarget('compare', ids, route, undefined), ids)
  assert.deepEqual(ui.selectTarget('compare', ids, 'm2', undefined), ['m1', 'm3', 'm4'])
  assert.deepEqual(ui.selectTarget('batch', ids, route, undefined), [...ids, route])
  assert.deepEqual(ui.selectTarget('compare', [], 'm1', 'm1'), ['current'])
})

test('opening a library never schedules a request and a fresh multi-mode selection omits an incomplete manual draft', () => {
  assert.deepEqual(ui.initialTargets(defaults()), [])
  assert.deepEqual(ui.initialTargets({ ...defaults(), model: 'example' }), [])
  assert.deepEqual(ui.initialTargets(current), ['current'])
  assert.deepEqual(ui.initialTargets(resolveTarget(route, defaults(), lib, catalog)), ['current'])
})

test('signatures mark stale results without retaining endpoint data, prompts or transient credentials', () => {
  const options = {
    mode: 'quick' as const,
    revision: 3,
    ids: ['current'],
    repeat: 3,
    parallel: 1,
    interval: 0,
    override: false,
  }
  const signature = ui.runSignature(options, lib)
  assert.notEqual(ui.runSignature({ ...options, revision: 4 }, lib), signature)
  assert.equal(ui.runSignature({ ...options, repeat: 8, parallel: 3 }, lib), signature)
  const multi = { ...options, mode: 'batch' as const, ids: ['m1', 'm2'] }
  const batch = ui.runSignature(multi, lib)
  assert.notEqual(ui.runSignature({ ...multi, repeat: 2 }, lib), batch)
  assert.notEqual(ui.runSignature({ ...multi, ids: ['m2'] }, lib), batch)
  const rotated = { ...lib, connections: lib.connections.map((c) => ({ ...c, recordVersion: 'rotated' })) }
  assert.notEqual(ui.runSignature(multi, rotated), batch)
  assert.equal(ui.runSignature(multi, { ...lib, revision: 9 }), batch)
  assert.doesNotMatch(batch, /private-|https?:|X-Trace/)
})

test('reset restores the configured model and prompt without any current transient data', () => {
  const library = { ...lib, defaultTemplate: 'builtin-json' }
  const draft = ui.startingDraft(library, false)
  assert.equal(draft.modelId, 'm1')
  assert.equal(draft.stored, true)
  assert.match(draft.user, /JSON/)
  assert.equal(draft.key, '')
  assert.deepEqual(draft.images, [])
  assert.equal(ui.startingDraft({ ...lib, defaultModel: 'missing' }, true).user, 'Reply with OK only.')
})

test('unused draft parameters cannot block saved targets or open a hidden drawer', () => {
  const errors = { parameterIssue: 'conflict', user: 'invalid JSON' }
  assert.deepEqual(ui.editorIssue(errors, false), ['user', 'invalid JSON'])
  assert.deepEqual(ui.editorIssue(errors, true), ['parameterIssue', 'conflict'])
  assert.equal(ui.editorIssue({ parameterIssue: 'conflict' }, false), undefined)
  assert.deepEqual(ui.editorIssue({ images: 'reading' }, false), ['images', 'reading'])
})

test('the prompt follows selected target capabilities instead of an unused DSH draft', () => {
  const managed = resolveTarget(route, defaults(), lib, catalog)
  const source = { ...managed, system: 'test', user: '保留输入' }
  const actual = ui.promptDraft(source, ['m1', 'm3'], lib, catalog)
  assert.equal(actual.provider, undefined)
  assert.equal(actual.user, '保留输入')
  assert.equal(actual.system, 'test')
  assert.equal(actual.key, '')
  assert.equal(ui.promptDraft(current, ['current', route], lib, catalog).provider, 'cloud')
  assert.equal(ui.promptDraft(current, ['current', 'm4'], lib, catalog).provider, 'cloud')
  assert.equal(ui.promptDraft(current, ['current'], lib, catalog), current)
  const messages = {
    ...lib,
    connections: lib.connections.map((c) => (c.id === 'beta' ? { ...c, protocol: 'messages' as const } : c)),
  }
  assert.equal(ui.promptDraft(current, ['m1', 'm3'], messages, catalog).protocol, 'messages')
})

test('a shared connection in the save dialog stays compact only when nothing needs attention', () => {
  assert.equal(ui.expandConnection(true, false, false, 0), false)
  assert.equal(ui.expandConnection(false, false, false, 0), true)
  assert.equal(ui.expandConnection(true, true, false, 0), true)
  assert.equal(ui.expandConnection(true, false, true, 0), true)
  assert.equal(ui.expandConnection(true, false, false, 2), true)
})

test('clearing a field while editing the initial comparison target keeps its form visible', () => {
  const init = ui.enterMode({}, 'compare', current)
  assert.deepEqual(init.compare, ['current'])
  const rerender = ui.enterMode(init, 'compare', { ...current, model: '', url: '' })
  assert.deepEqual(rerender.compare, ['current'])
  assert.deepEqual(ui.enterMode({ batch: [] }, 'batch', current).batch, [])
})

test('equivalent encoded targets are a duplicate even if the form representation differs', () => {
  const b = { ...current, params: { ...current.params, maxTokens: 32 } }
  assert.equal(ui.duplicateTarget([b, { ...b, params: { ...b.params, maxField: 'auto' } }]), true)
  assert.equal(
    ui.duplicateTarget([current, { ...current, params: { ...current.params, extra: { temperature: 0 } } }]),
    true,
  )
  assert.equal(
    ui.duplicateTarget([current, { ...current, params: { ...current.params, extra: { temperature: 0.3 } } }]),
    false,
  )
})

test('cancelling the last pending jobs interrupts the remaining interval without stopping other targets', async () => {
  const { schedule } = await import('../src/shared/jobs.ts')
  const group = new AbortController()
  const queue = new Map(['a', 'b', 'c'].map((id) => [id, new AbortController()]))
  const started: string[] = []
  await schedule(['a', 'b', 'c'], 1, 20, group.signal, async (id) => {
    started.push(id)
    queue.delete(id)
    ui.stopJob(group, queue, 'b')
    assert.ok(queue.get('b')?.signal.aborted)
    assert.equal(group.signal.aborted, false)
    ui.stopJob(group, queue, 'c')
  })
  assert.deepEqual(started, ['a'])
  assert.ok(group.signal.aborted)
})
