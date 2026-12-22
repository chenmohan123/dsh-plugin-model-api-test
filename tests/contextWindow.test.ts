import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import { savedDraft } from '../src/shared/jobs.ts'
import { buildRequest } from '../src/protocols/request.ts'
import type { Library, Translate } from '../src/shared/types.ts'
import { afterModelEdit, detailResult, knownMetadata, listMatch, savedTarget } from '../src/client/overlays.ts'
import { setLocalWindow } from '../src/shared/contextWindow.ts'
import {
  applyWindow,
  contextAction,
  contextBadge,
  parseWindowInput,
  sameWindowDraft,
  recoverWindow,
} from '../src/client/contextWindow.ts'

const zh: Translate = (z) => z
const en: Translate = (_, e) => e
const lib: Library = {
  revision: 3,
  templates: [],
  connections: [
    {
      id: 'one',
      name: 'Test',
      protocol: 'chat',
      url: 'https://demo.invalid/v1',
      headers: { 'X-Tenant': 'blue' },
      hasKey: false,
      timeout: 80,
      recordVersion: 'c1',
    },
  ],
  models: [
    {
      id: 'm',
      name: 'Model',
      model: 'item',
      connectionId: 'one',
      recordVersion: 'v1',
      params: { stream: true, maxTokens: 400 },
      info: { id: 'item', context: 262144, manualContext: true, source: 'api' },
    },
    {
      id: 'm2',
      name: 'Model',
      model: 'item',
      provider: 'office',
      recordVersion: 'v2',
      params: { stream: true },
    },
  ],
}
const direct = savedDraft(defaults(), lib, 'm')

test('refreshing server context never replaces a local window, including legacy records', () => {
  for (const info of [
    { id: 'item', context: 262144, manualContext: true, source: 'api' },
    { id: 'item', context: 262144, source: '手填' },
    { id: 'item', context: 262144, source: 'Manual' },
    { id: 'item', localContext: 262144 },
  ]) {
    const first = detailResult(info, { id: 'item', context: 1048576, source: 'catalog' })
    assert.equal(first.info?.localContext, 262144)
    assert.equal(first.info?.context, 1048576)
    assert.equal(first.cached?.has('context'), false)
    const same = detailResult(first.info, { id: 'item', context: 262144, source: 'api' })
    assert.equal(same.info?.localContext, 262144)
    const sparse = detailResult(same.info, { id: 'item', vision: false, source: 'api' })
    assert.equal(sparse.info?.context, 262144)
    assert.equal(sparse.info?.localContext, 262144)
    assert.ok(sparse.cached?.has('context'))
    assert.equal(detailResult(sparse.info, { id: 'other', context: 128 }).info?.localContext, undefined)
  }
})

test('legacy hand-entered data alone is not a reported server limit', () => {
  const info = knownMetadata(direct, lib, undefined, [], [])
  assert.equal(info?.localContext, 262144)
  assert.equal(info?.context, undefined)
  assert.equal(
    knownMetadata(direct, lib, undefined, [{ id: 'item', context: 1048576 }], [])?.localContext,
    262144,
  )
  assert.equal(lib.models[0].info?.context, 262144)
})

test('a later explicit list refresh retains a temporary local override only for its exact model', () => {
  const known = { id: 'item', context: 8192, localContext: 262144, vision: true, source: 'api' }
  const other = { id: 'Item', source: 'api', context: 32768 }
  const result = listMatch(
    known,
    [other, { id: 'item', source: 'api', context: 1048576, vision: false }],
    'item',
  )
  assert.equal(result?.info?.context, 1048576)
  assert.equal(result?.info?.localContext, 262144)
  assert.equal(result?.info?.vision, false)
  assert.equal(result?.info?.source, 'catalog')
  assert.equal(listMatch(known, [other], 'item'), undefined)
  assert.equal(listMatch(known, [other], 'Item')?.info?.localContext, undefined)
})

test('restoring the only local window removes the previous-data notice and returns to server follow', () => {
  const previous = detailResult({ id: 'item', localContext: 8192 }, undefined)
  const next = applyWindow(previous, 'item', undefined)
  assert.equal(next.status, 'missing')
  assert.equal(next.info, undefined)
  const both = detailResult(undefined, { id: 'item', context: 1048576, source: 'catalog' })
  const local = applyWindow(both, 'item', 262144)
  assert.equal(local.info?.localContext, 262144)
  const reset = applyWindow(local, 'item', undefined)
  assert.deepEqual(reset.info, both.info)
  assert.equal(reset.status, 'current')
})

test('the compact capacity and its exact localized tooltip follow the local override, then the latest server', () => {
  const service = { id: 'item', context: 1048576, source: 'catalog' }
  const found = detailResult(undefined, service)
  const local = setLocalWindow(found.info, 'item', 262144)
  assert.equal(contextBadge(local, zh, found)?.text, '256K')
  assert.match(contextBadge(local, zh, found)!.hint, /262,144.*手填/)
  assert.match(contextBadge(local, zh, found)!.hint, /1,048,576/)
  const reset = setLocalWindow(local, 'item')
  assert.deepEqual(reset, service)
  assert.equal(contextBadge(reset, zh, found)?.text, '1M')
  assert.match(contextBadge(reset, zh, found)!.hint, /1,048,576.*模型列表/)
  const again = detailResult(local, { id: 'item', context: 131072, source: 'api' })
  assert.equal(contextBadge(again.info, en, again)?.text, '256K')
  assert.equal(contextBadge(setLocalWindow(again.info, 'item'), en, again)?.text, '128K')
  assert.match(contextBadge(again.info, en, again)!.hint, /Manual/)
  assert.match(contextBadge(reset, en)!.hint, /Cached/)
  const stale = detailResult(service, { id: 'item', source: 'api', vision: false })
  assert.match(contextBadge(stale.info, zh, stale)!.hint, /缓存/)
  assert.equal(contextBadge({ id: 'm', maxPositionEmbeddings: 4096 }, zh), undefined)
  assert.equal(contextBadge({ id: 'm', context: 0 }, zh), undefined)
  assert.equal(contextBadge({ id: 'm', context: 512 }, zh)?.text, '512')
  assert.equal(contextBadge({ id: 'm', context: 1000000 }, zh)?.text, '1M')
  assert.equal(contextBadge({ id: 'm', context: 409600 }, zh)?.text, '400K')
  assert.equal(contextBadge({ id: 'm', context: 32768, source: '手填' }, zh)?.text, '32K')
})

test('saving a context-only action can adopt the new record revision without replacing the live draft', () => {
  const d = {
    ...direct,
    params: { stream: false, temperature: 0.8 },
    system: 'keep',
    user: 'test',
    key: 'temporary',
    raw: '{"model":"custom"}',
  }
  const lib2 = {
    ...lib,
    revision: 4,
    models: [
      { ...lib.models[0], recordVersion: 'v3', info: { id: 'item', context: 1048576, localContext: 32768 } },
    ],
  }
  const applied = afterModelEdit(d, lib2, 'm', false)
  assert.deepEqual(applied, { ...d, revision: 4, modelVersion: 'v3' })
  assert.deepEqual(buildRequest({ ...applied, raw: undefined }), buildRequest({ ...d, raw: undefined }))
  assert.equal(contextAction({ ...applied, key: '' }, lib2, lib2.models[0].info, undefined)?.revision, 4)
})

test('the local input accepts pasted token counts or follow but rejects invalid values instead of resetting', () => {
  assert.equal(parseWindowInput(' 1,048,576 '), 1048576)
  assert.equal(parseWindowInput('262144'), 262144)
  assert.equal(parseWindowInput(''), undefined)
  for (const bad of ['0', '-1', '1,2', '1.2', '1e4', '256K', '9007199254740992'])
    assert.equal(parseWindowInput(bad), null, bad)
})

test('the context action is scoped to the unchanged model target and contains no part of the test request', () => {
  const draft = { ...direct, user: 'draft text', raw: 'private JSON' }
  const info = { id: 'item', context: 1048576, localContext: 262144 }
  assert.deepEqual(contextAction(draft, lib, info, 262144), {
    op: 'context',
    revision: 3,
    id: 'm',
    context: 1048576,
    localContext: 262144,
  })
  assert.equal(contextAction(draft, lib, info, undefined)?.localContext, null)
  for (const patch of [
    { modelId: undefined },
    { model: 'ITEM' },
    { url: 'https://other.invalid' },
    { headers: { 'X-Tenant': 'red' } },
    { connectionId: 'other' },
  ]) {
    assert.equal(contextAction({ ...draft, ...patch }, lib, info, 8192), undefined)
  }
  assert.equal(contextAction(savedDraft(defaults(), lib, 'm2'), lib, info, 8192)?.id, 'm2')
  assert.throws(() => contextAction({ ...draft, modelVersion: 'old' }, lib, info, 123), /刷新/)
  assert.throws(() => contextAction(draft, lib, { id: 'other', context: 128 }, 123), /刷新/)
  const changed = { ...lib, models: [{ ...lib.models[0], info }] }
  assert.deepEqual(buildRequest(savedDraft(defaults(), changed, 'm')), buildRequest(direct))
  assert.equal(buildRequest(direct).body.max_tokens, 400)
})

test('a temporary key or private header cannot borrow or write context from the original account', () => {
  const db = structuredClone(lib)
  db.connections[0].hasKey = true
  const saved = savedDraft(defaults(), db, 'm')
  const info = { id: 'item', context: 8192 }
  assert.equal(contextAction(saved, db, info, 4096)?.id, 'm')
  for (const d of [
    { ...saved, key: 'other-account' },
    { ...saved, headers: { ...saved.headers, Authorization: 'Bearer other-account' } },
    { ...saved, stored: false },
  ]) {
    assert.equal(contextAction(d, db, info, 4096), undefined)
    assert.equal(savedTarget(d, db), undefined)
    assert.equal(knownMetadata(d, db, undefined, [], []), undefined)
  }
})

test('raw mode preserves the applied draft window, but not after a target or credential switch', () => {
  const draft = { ...direct, modelId: undefined, modelVersion: undefined, key: 'one' }
  const raw = { ...draft, raw: '{}', timeout: 15, params: { stream: false, temperature: 0.1 } }
  assert.equal(sameWindowDraft(draft, raw), true)
  for (const changes of [
    { key: 'two' },
    { headers: { ...draft.headers, Authorization: 'new' } },
    { model: 'other' },
    { url: 'https://other.invalid' },
    { listUrl: 'https://other.invalid/models' },
    { auth: 'none' as const },
  ]) {
    assert.equal(sameWindowDraft(draft, { ...raw, ...changes }), false)
  }
})

test('reloading after a conflict adopts the new version without applying or overwriting draft settings', () => {
  const next = structuredClone(lib)
  next.revision = 7
  next.models[0].recordVersion = 'v3'
  next.models[0].info = { id: 'item', context: 524288, localContext: 131072 }
  const draft = { ...direct, user: 'keep', raw: '{}', params: { stream: true, maxTokens: 20 } }
  const lookup = detailResult(undefined, { id: 'item', context: 1048576 })
  const recovered = recoverWindow(draft, next, lookup)
  assert.equal(recovered.attached, true)
  assert.deepEqual(recovered.draft, { ...draft, revision: 7, modelVersion: 'v3' })
  assert.equal(recovered.lookup.info?.localContext, 131072)
  assert.equal(recovered.lookup.info?.context, 524288)
  assert.equal(contextAction(recovered.draft, next, recovered.lookup.info, 262144)?.revision, 7)
  assert.equal(next.models[0].info.localContext, 131072)
  const unrelated = recoverWindow(draft, { ...lib, revision: 5 }, lookup)
  assert.equal(unrelated.lookup.info?.context, 1048576)
  for (const changed of [
    { ...next, models: [] },
    { ...next, connections: [{ ...next.connections[0], url: 'https://other.invalid' }] },
    { ...next, connections: [{ ...next.connections[0], recordVersion: 'rotated' }] },
  ]) {
    const detached = recoverWindow(draft, changed, lookup)
    assert.equal(detached.attached, false)
    assert.equal(detached.draft.user, 'keep')
    assert.equal(detached.draft.raw, '{}')
    assert.equal(detached.draft.modelId, undefined)
    assert.equal(detached.draft.connectionId, undefined)
    assert.equal(contextAction(detached.draft, changed, detached.lookup.info, 262144), undefined)
  }
})
