import assert from 'node:assert/strict'
import { test } from 'node:test'
import { edit } from '../src/client/state.ts'
import {
  parameterPatches,
  parameterProblem,
  parameterValues,
  rawProblem,
} from '../src/editor/parameterDrawer.ts'
import { defaults } from '../src/shared/defaults.ts'
import type { Draft, Translate } from '../src/shared/types.ts'

const zh: Translate = (zh) => zh
const en: Translate = (_, en) => en
const initial: Draft = {
  ...defaults(),
  model: 'example',
  url: 'https://example.test',
  key: 'temporary',
  headers: { 'X-Example': 'old' },
  stored: true,
  visionHint: true,
}

test('parameter strip distinguishes omitted, zero, automatic Messages limit and explicit effort', () => {
  assert.deepEqual(parameterValues(initial, zh), ['0', '自动', '默认', '120 s'])
  const d: Draft = {
    ...initial,
    protocol: 'messages',
    params: { ...initial.params, thinking: 'on', effort: 'high' },
  }
  assert.deepEqual(parameterValues(d, en), ['Omitted', '1024', 'high', '120 s'])
  assert.deepEqual(
    parameterValues({ ...d, params: { ...d.params, temperatureExplicit: true, maxTokens: 4096 } }, en),
    ['0', '4096', 'high', '120 s'],
  )
})

test('applying parameters sends only changes, preserving later prompt and image edits', () => {
  assert.deepEqual(parameterPatches(initial, structuredClone(initial)), [])
  const edited = edit(initial, { timeout: 42, user: 'old', params: { stream: false, temperature: 0 } })
  const patches = parameterPatches(initial, edited)
  assert.deepEqual(patches, [{ timeout: 42, params: { stream: false, temperature: 0 } }])
  const latest = { ...initial, user: 'latest', images: [{ data: '', name: 'sample', size: 2 }] }
  assert.deepEqual(patches.reduce<Draft>(edit, latest), { ...latest, timeout: 42, params: edited.params })
})

test('connection changes clear credentials even if reverted; only newly entered headers survive apply', () => {
  const changed = edit(initial, { exact: true })
  assert.deepEqual(parameterPatches(initial, changed), [{ exact: true }])
  for (const draft of [
    changed,
    edit(changed, { exact: undefined }),
    edit(changed, { headers: { New: 'ok' } }),
  ]) {
    const result: Draft = parameterPatches(initial, draft).reduce<Draft>(edit, initial)
    assert.equal(result.key, '')
    assert.equal(result.stored, false)
    assert.equal(result.visionHint, undefined)
    assert.deepEqual(result.headers, draft.headers)
  }
  assert.equal(initial.key, 'temporary')
  assert.deepEqual(initial.headers, { 'X-Example': 'old' })
})

test('invalid saved settings point to a concrete input, including in collapsed sections', () => {
  const d: Draft = { ...initial, protocol: 'responses' }
  assert.equal(parameterProblem(d, zh), undefined)
  assert.equal(parameterProblem({ ...d, timeout: 0 }, zh)?.field, 'timeout')
  assert.equal(parameterProblem({ ...d, params: { stream: true, topK: 1 } }, zh)?.field, 'topK')
  assert.equal(
    parameterProblem({ ...d, params: { stream: true, repetitionPenalty: 1 } }, zh)?.field,
    'repetitionPenalty',
  )
  assert.equal(parameterProblem({ ...d, params: { stream: true, format: 'json_schema' } }, zh)?.field, 'schema')
  assert.equal(parameterProblem({ ...d, headers: { X: 'bad\nvalue' } }, zh)?.field, 'headers')
})

test('blocked header names, unsafe list addresses and output field collisions point to their own controls', () => {
  assert.equal(parameterProblem({ ...initial, headers: { Host: 'example.test' } }, en)?.field, 'headers')
  assert.equal(parameterProblem({ ...initial, listUrl: 'relative' }, en)?.field, 'listUrl')
  assert.equal(
    parameterProblem({ ...initial, protocol: 'messages', version: 'bad\nvalue' }, zh)?.field,
    'version',
  )
  const params = { ...initial.params, maxTokens: 123, maxField: 'temperature' }
  assert.equal(parameterProblem({ ...initial, params }, en)?.field, 'maxField')
})

test('invalid prompts, unsafe fields and pending photos block switching to raw mode', () => {
  const d = edit(initial, { params: { stream: true, maxTokens: 44 } })
  assert.equal(rawProblem(d), '')
  assert.equal(rawProblem(d, 'Reading images'), 'Reading images')
  assert.ok(rawProblem({ ...d, user: '' }))
  assert.ok(rawProblem({ ...d, params: { ...d.params, extra: { model: 'override' } } }))
})
