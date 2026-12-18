import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import { maskUrl, savedDraft } from '../src/shared/jobs.ts'
import type { Library, SavedConnection } from '../src/shared/types.ts'
import { edit } from '../src/client/state.ts'
import { changeRows, prepareSave, saveAddress } from '../src/client/save.ts'

function example() {
  const connection: SavedConnection = {
    id: 'office',
    name: 'Office',
    protocol: 'chat',
    url: 'https://office.test/v1',
    hasKey: true,
    timeout: 120,
    headers: { 'X-Project': 'red', 'X-Trace': 'trace-value' },
    recordVersion: 'c1',
  }
  const lib: Library = {
    revision: 7,
    templates: [],
    connections: [connection, { ...connection, id: 'other' }],
    models: [
      {
        id: 'a',
        name: 'Alpha',
        model: 'alpha',
        params: { stream: true },
        connectionId: 'office',
        recordVersion: 'a1',
      },
      { id: 'b', name: 'Beta', model: 'beta', params: { stream: true }, connectionId: 'office' },
      { id: 'c', name: 'Alpha', model: 'alpha', params: { stream: true }, connectionId: 'other' },
      { id: 'd', name: 'Managed', model: 'alpha', params: { stream: true }, provider: 'route' },
    ],
  }
  const d = savedDraft(defaults(), lib, 'a')
  const fields = {
    name: 'Alpha',
    connectionName: 'Office',
    context: '',
    note: '',
    copy: false,
    separate: false,
    credential: 'keep' as const,
  }
  return { connection, lib, d, fields }
}

test('saving model settings leaves other users of the connection alone, even with an unremembered key', () => {
  const { lib, d, fields } = example()
  const before = structuredClone(lib)
  const { action, impact } = prepareSave(
    lib,
    {
      ...d,
      key: 'temporary-key',
      user: 'a private prompt',
      params: { stream: false, temperature: 0.2 },
      headers: { 'X-Trace': 'trace-value', 'X-Project': 'red', Authorization: 'Bearer temporary-key' },
    },
    { ...fields, name: 'My model', note: 'sample', context: '32768' },
  )
  assert.deepEqual(impact.changed, [])
  assert.equal(impact.confirm, false)
  assert.equal(impact.credential, 'keep')
  assert.equal(action.draft.modelId, 'a')
  assert.equal(action.draft.connectionId, 'office')
  assert.equal(action.info?.context, 32768)
  assert.equal(action.name, 'My model')
  assert.equal(action.draft.params.temperature, 0.2)
  assert.doesNotMatch(JSON.stringify({ action, impact }), /temporary-key|private prompt/)
  assert.deepEqual(lib, before)
})

test('the save view shows the endpoint but hides query values and credentials repeated in the path', () => {
  const { d } = example()
  const draft = { ...d, key: 'test-encoded/key', headers: { Authorization: 'Bearer header-secret' } }
  const url = 'https://demo.test/test-encoded%2Fkey/header-secret/v1?api_key=secret&region=east'
  const shown = saveAddress(url, draft)
  assert.match(shown, /^https:\/\/demo\.test\//)
  assert.match(shown, /\/v1\?region=REDACTED/)
  assert.doesNotMatch(shown, /test-encoded|header-secret|east|api_key/)
  assert.equal(saveAddress('https://name:pass@demo.test', draft), '')
})

test('address summaries hide recognizable credentials in path segments without a draft', () => {
  for (const part of [
    'token=sk-1234567890',
    'api_key%3Dprivate',
    'prefix;token=private',
    'token/private',
    'x-sk-1234567890',
    'auth%3Aprivate',
  ]) {
    const raw = `https://demo.test/gateway/${part}/v1`
    for (const label of [saveAddress(raw), maskUrl(raw)]) {
      assert.doesNotMatch(label, /private|1234567890/)
      assert.match(label, /^https:\/\/demo\.test\/gateway\/.*REDACTED.*\/v1$/)
    }
  }
  assert.equal(saveAddress('https://demo.test/gateway/v1/models'), 'https://demo.test/gateway/v1/models')
})

test('a connection rename separately identifies the existing models with this connection ID', () => {
  const { lib, d, fields } = example()
  const { action, impact } = prepareSave(lib, d, { ...fields, connectionName: ' Studio ' })
  assert.deepEqual(impact.changed, ['name'])
  assert.deepEqual(
    impact.others.map((m) => m.id),
    ['b'],
  )
  assert.equal(impact.confirm, false)
  assert.equal(impact.credential, 'keep')
  assert.equal(action.connectionName, 'Studio')
  assert.equal(action.draft.url, 'https://office.test/v1')
})

test('the confirmation names the other model ID if it shares the current alias and connection', () => {
  const { lib, d, fields } = example()
  lib.models[1].name = 'Alpha'
  const { impact } = prepareSave(lib, { ...d, timeout: 15 }, fields)
  assert.deepEqual(impact.others, [{ id: 'b', name: 'Alpha · beta' }])
})

test('changing the destination reports removed headers and credentials without disclosing their values', () => {
  const { lib, d, fields } = example()
  const moved = edit(d, { url: 'https://new.test/v1?region=hidden-value' })
  const { impact, action } = prepareSave(lib, moved, fields)
  assert.deepEqual(impact.changed, ['url', 'headers', 'credentials'])
  assert.equal(impact.credential, 'detach')
  assert.equal(impact.confirm, true)
  assert.notEqual(action.confirmShared, true)
  assert.deepEqual(
    impact.others.map((m) => m.name),
    ['Beta'],
  )
  assert.doesNotMatch(JSON.stringify(impact), /trace-value|hidden-value/)
})

test('keeping old credentials is unavailable after changing the target, even if a replacement is selected', () => {
  const { lib, d, fields } = example()
  const moved = { ...edit(d, { url: 'https://fresh.test/v1' }), key: 'new-key' }
  assert.equal(prepareSave(lib, moved, fields).impact.canKeep, false)
  assert.equal(prepareSave(lib, moved, { ...fields, credential: 'remember' }).impact.canKeep, false)
  assert.equal(prepareSave(lib, d, { ...fields, credential: 'clear' }).impact.canKeep, true)
  assert.equal(prepareSave(lib, d, { ...fields, separate: true }).impact.canKeep, false)
})

test('a change to any shared operational field is visible even when exactly one other model depends on it', () => {
  const { lib, d, fields } = example()
  for (const [key, value] of Object.entries({
    auth: 'none',
    protocol: 'messages',
    listUrl: 'https://office.test/models',
    exact: true,
    version: '2023-06-01',
    dashMode: 'text',
    timeout: 12,
    headers: { 'X-Region': 'east' },
  })) {
    const { impact } = prepareSave(lib, { ...d, [key]: value }, fields)
    assert.equal(impact.confirm, true, key)
    assert.equal(impact.changed[0], key)
    assert.equal(impact.credential, ['timeout', 'headers'].includes(key) ? 'keep' : 'detach')
  }
  assert.deepEqual(
    prepareSave(lib, { ...d, listUrl: '', exact: false, auth: 'auto', version: '', dashMode: 'auto' }, fields)
      .impact.changed,
    [],
  )
})

test('review rows explain before and after values and never include header or key contents', () => {
  const { lib, connection, d, fields } = example()
  const save = prepareSave(
    lib,
    {
      ...d,
      url: 'https://next.test/v1',
      timeout: 30,
      headers: { Authorization: 'Bearer sensitive-token' },
    },
    { ...fields, credential: 'remember' },
  )
  const rows = changeRows(connection, save, (zh) => zh)
  assert.deepEqual(
    rows.map((r) => r.field),
    ['url', 'timeout', 'headers', 'credentials'],
  )
  assert.equal(rows[0].before, 'https://office.test/v1')
  assert.equal(rows[0].after, 'https://next.test/v1')
  assert.match(rows[1].before!, /120/)
  assert.match(rows[1].after, /30/)
  assert.match(rows[3].after, /替换/)
  assert.doesNotMatch(JSON.stringify(rows), /sensitive-token|trace-value|X-Trace|Authorization/)
})

test('copying and splitting are independent and a new connection never clears the old key', () => {
  const { lib, d, fields } = example()
  const copy = prepareSave(lib, { ...d, timeout: 33 }, { ...fields, copy: true })
  assert.equal(copy.action.draft.modelId, undefined)
  assert.equal(copy.action.draft.modelVersion, undefined)
  assert.equal(copy.action.draft.connectionId, 'office')
  assert.deepEqual(
    copy.impact.others.map((m) => m.id),
    ['a', 'b'],
  )
  assert.equal(copy.impact.confirm, true)
  for (const copy of [false, true]) {
    const { action, impact } = prepareSave(lib, d, { ...fields, separate: true, copy, credential: 'clear' })
    assert.equal(action.draft.modelId, copy ? undefined : 'a')
    assert.equal(action.draft.connectionId, undefined)
    assert.equal(action.draft.connectionVersion, undefined)
    assert.equal(action.draft.stored, false)
    assert.equal(action.clearKey, false)
    assert.equal(impact.credential, 'none')
    assert.equal(impact.confirm, false)
    assert.deepEqual(impact.others, [])
  }
})

test('credential replacements, additions and clearing use the same intent as the submitted payload', () => {
  const { lib, connection, d, fields } = example()
  const clear = prepareSave(lib, d, { ...fields, credential: 'clear' })
  assert.equal(clear.impact.credential, 'clear')
  assert.equal(clear.impact.confirm, true)
  assert.equal(clear.action.clearKey, true)
  const entered = { ...d, headers: { ...d.headers, 'X-Token': 'test-sensitive' } }
  const replace = prepareSave(lib, entered, { ...fields, credential: 'remember' })
  assert.equal(replace.impact.credential, 'replace')
  assert.deepEqual(replace.impact.changed, ['credentials'])
  assert.equal(replace.impact.confirm, true)
  assert.doesNotMatch(JSON.stringify(replace.impact), /test-sensitive/)
  assert.equal(replace.action.remember, true)
  connection.hasKey = false
  const add = prepareSave(lib, { ...d, key: 'sample' }, { ...fields, credential: 'remember' })
  assert.equal(add.impact.credential, 'add')
  assert.equal(add.impact.confirm, true)
  assert.equal(prepareSave(lib, d, { ...fields, credential: 'remember' }).impact.confirm, false)
})

test('a model added to an existing connection can affect even its only previous user', () => {
  const { lib, d, fields } = example()
  lib.models.splice(1, 1)
  assert.equal(prepareSave(lib, { ...d, timeout: 10 }, fields).impact.confirm, false)
  const another = edit(d, { model: 'new-model', timeout: 10 })
  const { impact } = prepareSave(lib, another, fields)
  assert.deepEqual(
    impact.others.map((m) => m.id),
    ['a'],
  )
  assert.equal(impact.confirm, true)
})

test('managed and first-time saves have no shared side effects', () => {
  const { lib, fields } = example()
  for (const d of [
    savedDraft(defaults(), lib, 'd'),
    { ...defaults(), model: 'fresh', url: 'https://demo.test' },
  ]) {
    const { impact, action } = prepareSave(lib, d, { ...fields, credential: 'clear' })
    assert.deepEqual(impact.others, [])
    assert.equal(impact.confirm, false)
    assert.equal(action.clearKey, false)
    assert.equal(action.draft.connectionId, undefined)
  }
})
