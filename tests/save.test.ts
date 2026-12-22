import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import { maskUrl, savedDraft } from '../src/shared/jobs.ts'
import type { Library, SavedConnection } from '../src/shared/types.ts'
import { edit } from '../src/client/state.ts'
import { changeRows, credentialControl, draftAfterSave, prepareSave, saveAddress } from '../src/client/save.ts'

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

test('only new direct connections preselect remembering a key or nonempty private headers', () => {
  const { lib, fields, d } = example()
  const draft = { ...defaults(), model: 'fresh', url: 'https://demo.test/v1' }
  for (const entry of [
    { ...draft, key: 'sample-new' },
    { ...draft, headers: { 'X-Token': 'sample-header' } },
  ]) {
    const control = credentialControl(entry, false)
    assert.equal(control.entered, true)
    assert.equal(prepareSave(lib, entry, { ...fields, credential: control.credential }).action.remember, true)
    const unchecked = credentialControl(entry, false, false)
    const save = prepareSave(lib, entry, { ...fields, credential: unchecked.credential })
    assert.equal(save.action.remember, false)
    assert.doesNotMatch(JSON.stringify(save), /sample-new|sample-header/)
  }
  for (const entry of [
    draft,
    { ...draft, key: '  ', headers: { 'X-Project': 'blue', Authorization: ' ' } },
    { ...draft, provider: 'cloud', key: 'test' },
  ]) {
    assert.equal(credentialControl(entry, false).entered, false)
    assert.equal(credentialControl(entry, false).credential, 'keep')
  }
  const temporary = { ...d, key: 'test', modelId: undefined }
  assert.equal(credentialControl(temporary, false).credential, 'keep')
  assert.equal(credentialControl({ ...d, key: 'test' }, false).credential, 'keep')
  assert.equal(credentialControl({ ...d, key: 'test' }, false, true, 'remember').credential, 'remember')
  assert.equal(credentialControl(d, false, true, 'remember').credential, 'keep')
})

test('new independent connections never inherit a clear or replacement intent and honor an explicit opt-out', () => {
  const { lib, d, fields } = example()
  const entered = { ...d, key: 'temporary-only' }
  const choice = credentialControl(entered, true, true, 'clear')
  assert.equal(choice.credential, 'remember')
  const prepared = prepareSave(lib, entered, { ...fields, separate: true, credential: choice.credential })
  assert.equal(prepared.action.clearKey, false)
  assert.equal(prepared.action.draft.connectionId, undefined)
  assert.equal(prepared.action.draft.stored, false)
  assert.equal(credentialControl(entered, true, false, 'remember').credential, 'keep')
  assert.equal(credentialControl(d, true, true, 'clear').credential, 'keep')
  assert.equal(credentialControl(entered, false, true).credential, 'keep')
})

test('removing saved credentials requires a review even with no other linked models', () => {
  const { lib, d, fields } = example()
  lib.models = lib.models.slice(0, 1)
  const withInput = { ...d, key: 'temporary-only', headers: { ...d.headers, 'X-Token': 'another-input' } }
  const keep = prepareSave(lib, withInput, fields)
  assert.equal(keep.impact.confirm, false)
  assert.equal(keep.action.clearKey, false)
  for (const current of [d, withInput]) {
    const credential = credentialControl(current, false, true, 'clear').credential
    const cleared = prepareSave(lib, current, { ...fields, credential })
    assert.equal(cleared.impact.confirm, true)
    assert.equal(cleared.action.clearKey, true)
    assert.equal(cleared.action.remember, false)
    assert.doesNotMatch(JSON.stringify(cleared), /temporary-only|another-input/)
  }
  const moved = prepareSave(lib, edit(d, { url: 'https://moved.test' }), fields)
  assert.equal(moved.impact.credential, 'detach')
  assert.equal(moved.impact.confirm, true)
})

test('detaching preserves newly typed credentials only at the new target, while clearing drops them', () => {
  const { lib, d, fields } = example()
  const moved = {
    ...edit(d, { url: 'https://new.test/v1' }),
    key: 'temporary-new',
    headers: { 'X-Token': 'new-only' },
  }
  const detach = prepareSave(lib, moved, fields)
  const next = structuredClone(lib)
  Object.assign(next.connections[0], { url: moved.url, hasKey: false, headers: {} })
  const active = draftAfterSave(moved, next, 'a', detach.action)
  assert.equal(active.key, moved.key)
  assert.deepEqual(active.headers, moved.headers)
  assert.equal(active.stored, false)
  const other = draftAfterSave(moved, next, 'c', detach.action)
  assert.equal(other.key, '')
  assert.equal(other.headers['X-Token'], undefined)
  const input = { ...d, key: 'temporary-new', headers: { ...d.headers, 'X-Token': 'new-only' } }
  const clear = prepareSave(lib, input, { ...fields, credential: 'clear' })
  const cleared = structuredClone(lib)
  cleared.connections[0].hasKey = false
  const restored = draftAfterSave(input, cleared, 'a', clear.action)
  assert.equal(restored.key, '')
  assert.equal(restored.headers['X-Token'], undefined)
  assert.equal(restored.stored, false)
})

test('saving a different endpoint cannot resurrect old metadata after an empty lookup', () => {
  const { lib, d, fields } = example()
  lib.models[0].info = { id: 'alpha', context: 8192, vision: true, source: 'catalog' }
  const switched = edit(d, { url: 'https://other.test/v1' })
  assert.equal(prepareSave(lib, switched, fields).action.info, undefined)
  assert.deepEqual(prepareSave(lib, switched, { ...fields, context: '4096' }).action.info, {
    id: 'alpha',
    localContext: 4096,
  })
  assert.deepEqual(prepareSave(lib, d, fields).action.info, lib.models[0].info)
})

test('editing context only marks that field, leaving the other model metadata and source alone', () => {
  const { lib, d, fields } = example()
  const original = { id: d.model, context: 8192, source: 'catalog', tools: true, vision: false }
  const changed = prepareSave(lib, d, { ...fields, context: '16384' }, original).action.info!
  assert.deepEqual(changed, { ...original, localContext: 16384 })
  assert.deepEqual(
    prepareSave(lib, d, { ...fields, context: '16384', copy: true }, changed).action.info,
    changed,
  )
  assert.deepEqual(prepareSave(lib, d, fields, original).action.info, original)
  assert.equal(prepareSave(lib, d, { ...fields, context: '8192' }, original).action.info?.localContext, 8192)
  const cleared = prepareSave(lib, d, fields, changed).action.info!
  assert.equal(cleared.context, 8192)
  assert.equal(cleared.localContext, undefined)
  assert.equal(cleared.vision, false)
  assert.equal(cleared.source, 'catalog')
})

test('clearing the only manual context removes the empty metadata record', () => {
  const { lib, d, fields } = example()
  const added = prepareSave(lib, d, { ...fields, context: '262144' }).action.info
  assert.equal(added?.localContext, 262144)
  assert.equal(prepareSave(lib, d, fields, added).action.info, undefined)
  assert.equal(
    prepareSave(lib, d, fields, { id: d.model, source: '手填', context: 262144 }).action.info,
    undefined,
  )
  assert.equal(prepareSave(lib, d, fields, { ...added!, vision: false }).action.info?.vision, false)
})

test('shared save warns only when a target change invalidates an existing sibling record', () => {
  const { lib, d, fields } = example()
  const moved = edit(d, { url: 'https://moved.test/v1' })
  assert.equal(prepareSave(lib, moved, fields).impact.resetsMetadata, false)
  lib.models[1].info = { id: 'beta', context: 8192, source: 'catalog' }
  assert.equal(prepareSave(lib, moved, fields).impact.resetsMetadata, true)
  assert.equal(prepareSave(lib, moved, { ...fields, separate: true }).impact.resetsMetadata, false)
  assert.equal(prepareSave(lib, { ...d, timeout: 22 }, fields).impact.resetsMetadata, false)
  assert.equal(prepareSave(lib, { ...d, headers: { 'X-Tenant': 'two' } }, fields).impact.resetsMetadata, true)
})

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
  assert.equal(action.info?.localContext, 32768)
  assert.equal(action.info?.context, undefined)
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
