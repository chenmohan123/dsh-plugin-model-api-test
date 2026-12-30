import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import { savedDraft } from '../src/shared/jobs.ts'
import type { Draft, Library, Store, Template } from '../src/shared/types.ts'
import { openStore } from '../src/storage/index.ts'

// The real domain validates on open, returns live immutable values and commits
// only after set succeeds. Keep our fake disk separate from that live view.
function fixture(disk?: string) {
  let open = false
  const records = new Map<string, any>()
  const fail = { write: false, remember: false, remove: false }
  const ctx = {
    storageDomain: {
      async open(spec: any) {
        assert.equal(open, false)
        // DSH storage UNIT_NAME_RE differs from the credentials segment grammar.
        assert.match(spec.name, /^[a-z][a-z0-9_]*$/)
        assert.equal(spec.version, 1)
        assert.deepEqual(spec.tables, {})
        assert.equal(spec.global.schema.safeParse(null).success, false)
        let current = spec.global.schema.parse(disk ? JSON.parse(disk) : spec.global.initial)
        open = true
        return {
          global: {
            get() {
              assert.ok(open)
              return current
            },
            async set(next: unknown) {
              assert.ok(open)
              if (fail.write) throw new Error('disk full')
              disk = JSON.stringify(next)
              current = next
            },
          },
          async close() {
            open = false
          },
        }
      },
    },
    credentials: {
      async readRecord(id: string) {
        assert.match(id, /^model-api-test\/[a-z][a-z0-9-]*$/)
        return structuredClone(records.get(id))
      },
      async modifyRecord(id: string, mutate: (old: any) => Promise<any>) {
        assert.match(id, /^model-api-test\/[a-z][a-z0-9-]*$/)
        if (fail.remember) throw new Error('demo-secret: credential store unavailable')
        const record = await mutate(records.get(id))
        if (record !== undefined) records.set(id, structuredClone(record))
        return records.get(id)
      },
      async deleteRecord(id: string) {
        assert.match(id, /^model-api-test\/[a-z][a-z0-9-]*$/)
        if (fail.remove) throw new Error('record locked')
        records.delete(id)
      },
    },
  }
  return { ctx, records, fail, disk: () => disk }
}

const direct = (patch: Partial<Draft> = {}): Draft => ({
  ...defaults(),
  model: 'small',
  url: 'https://api.example.test/v1',
  key: 'demo-secret',
  ...patch,
})
const template: Template = {
  id: '',
  name: 'JSON example',
  user: '{"q":0}',
  system: 'be brief',
  userMode: 'json',
  systemMode: 'text',
}

function selected(lib: Library, index = 0): Draft {
  const m = lib.models[index]
  const c = lib.connections.find((item) => item.id === m.connectionId)
  return {
    ...defaults(),
    ...c,
    modelId: m.id,
    model: m.model,
    provider: m.provider,
    connectionId: m.connectionId,
    params: m.params,
    revision: lib.revision,
    stored: c?.hasKey,
  }
}

function first(store: Store, draft = direct()) {
  return store.act({ op: 'save', revision: 0, name: 'Small', draft, remember: true })
}

test('the manual context marker survives a restart and portable roundtrip without storing transient source labels', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const info = {
    id: 'small',
    context: 262144,
    manualContext: true,
    source: 'api',
    maxOutput: 4096,
    vision: false,
  }
  await store.act({ op: 'save', revision: 0, name: 'Small', draft: direct(), info })
  await store.close()
  const reopened = await openStore(f.ctx)
  const other = await openStore(fixture().ctx)
  try {
    const snapshot = await reopened.snapshot()
    assert.deepEqual(snapshot.models[0].info, info)
    const data = await reopened.exportData(false)
    assert.deepEqual(data.models[0].info, info)
    const loaded = await other.act({ op: 'import', revision: 0, conflict: 'copy', data })
    assert.deepEqual(loaded.models[0].info, info)
  } finally {
    await reopened.close()
    await other.close()
  }
})

test('a context-only save retains the connection, credentials, other records and all unrelated model settings', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const firstModel = await store.act({
    op: 'save',
    revision: 0,
    remember: true,
    name: 'First',
    draft: direct(),
    note: 'keep',
    info: { id: 'small', context: 8192, manualContext: true, vision: false, source: 'api' },
  })
  const lib = await store.act({
    op: 'save',
    revision: 1,
    name: 'Second',
    draft: { ...selected(firstModel), modelId: undefined },
  })
  const before = lib.models[0]
  const update = {
    op: 'context' as const,
    revision: lib.revision,
    id: before.id,
    context: 1048576,
    localContext: 262144,
  }
  const next = await store.act(update)
  assert.deepEqual(next.models[0].info, {
    id: 'small',
    context: 1048576,
    localContext: 262144,
    vision: false,
    source: 'api',
  })
  assert.deepEqual(next.models[1], lib.models[1])
  assert.deepEqual(next.connections, lib.connections)
  assert.equal(next.models[0].note, 'keep')
  assert.deepEqual(next.models[0].params, before.params)
  assert.equal((await store.resolve(selected(next))).key, 'demo-secret')
  assert.deepEqual((await store.exportData(false)).models[0].info, next.models[0].info)
  await assert.rejects(store.act(update), /配置已更改/)
  await store.close()
  const reopened = await openStore(f.ctx)
  try {
    const restored = await reopened.snapshot()
    assert.deepEqual(restored.models[0].info, next.models[0].info)
    const follow = await reopened.act({
      op: 'context',
      id: before.id,
      revision: restored.revision,
      localContext: null,
    })
    assert.equal(follow.models[0].info?.context, 1048576)
    assert.equal(follow.models[0].info?.localContext, undefined)
  } finally {
    await reopened.close()
  }
})

test('invalid context values, missing records and failed writes cannot change stored settings', async () => {
  const f = fixture(),
    store = await openStore(f.ctx)
  try {
    const lib = await first(store)
    const action = {
      op: 'context' as const,
      revision: lib.revision,
      id: lib.models[0].id,
      localContext: 262144,
    }
    for (const n of [-1, 0, 1.2, Number.MAX_SAFE_INTEGER + 1, NaN]) {
      await assert.rejects(store.act({ ...action, localContext: n }), /上下文/)
      await assert.rejects(store.act({ ...action, context: n }), /上下文/)
    }
    await assert.rejects(store.act({ ...action, id: 'missing' }), /配置已更改/)
    f.fail.write = true
    await assert.rejects(store.act(action), /配置写入失败/)
    assert.deepEqual(await store.snapshot(), lib)
  } finally {
    await store.close()
  }
})

test('a gateway that cannot accept stream_options keeps its explicit omission after restart', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  await first(store, direct({ params: { stream: true, includeUsage: 'omit' } }))
  await store.close()
  const reopened = await openStore(f.ctx)
  try {
    const { buildRequest } = await import('../src/protocols/request.ts')
    const draft = selected(await reopened.snapshot())
    assert.ok(!('stream_options' in buildRequest(draft).body))
    assert.equal((await reopened.exportData(false)).models[0].params.includeUsage, 'omit')
  } finally {
    await reopened.close()
  }
})

test('the save dialog remembers new input only on save, keeps edits by default and supports explicit replacement and removal', async () => {
  const { credentialControl, prepareSave } = await import('../src/client/save.ts')
  const f = fixture(),
    store = await openStore(f.ctx)
  const fields = {
    name: 'Small',
    connectionName: 'Fixture',
    context: '',
    note: '',
    copy: false,
    separate: false,
  }
  try {
    const fresh = direct({ headers: { 'X-Token': 'fixture-header', 'X-Trace': 'ordinary' } })
    const add = prepareSave(await store.snapshot(), fresh, {
      ...fields,
      credential: credentialControl(fresh, false).credential,
    })
    assert.equal(f.records.size, 0)
    const saved = await store.act(add.action)
    assert.equal(saved.connections[0].hasKey, true)
    assert.equal((await store.resolve(selected(saved))).headers['X-Token'], 'fixture-header')
    const edit = { ...selected(saved), key: 'fixture-replacement' }
    const keep = await store.act(
      prepareSave(saved, edit, { ...fields, credential: credentialControl(edit, false).credential }).action,
    )
    assert.equal((await store.resolve(selected(keep))).key, 'demo-secret')
    const replace = prepareSave(
      keep,
      { ...selected(keep), key: 'fixture-replacement' },
      { ...fields, credential: 'remember' },
    )
    const replaced = await store.act(replace.action)
    const live = await store.resolve(selected(replaced))
    assert.equal(live.key, 'fixture-replacement')
    assert.deepEqual(live.headers, { 'X-Trace': 'ordinary' })
    assert.doesNotMatch(
      JSON.stringify(await store.exportData(false)) + f.disk(),
      /demo-secret|fixture-header|fixture-replacement/,
    )
    const clear = prepareSave(replaced, selected(replaced), { ...fields, credential: 'clear' })
    assert.equal(clear.impact.confirm, true)
    assert.equal(f.records.size, 1)
    const cleared = await store.act(clear.action)
    assert.equal(cleared.connections[0].hasKey, false)
    assert.equal(f.records.size, 0)
  } finally {
    await store.close()
  }
})

test('opting out on a separate connection keeps only this draft’s input, never the original saved credentials', async () => {
  const { credentialControl, draftAfterSave, prepareSave } = await import('../src/client/save.ts')
  const f = fixture()
  const store = await openStore(f.ctx)
  try {
    const lib = await first(store, direct({ headers: { 'X-Token': 'original-private' } }))
    const d = {
      ...selected(lib),
      key: 'temporary-only',
      headers: { 'X-Api-Key': 'new-private', 'X-Project': 'lab' },
    }
    const { action } = prepareSave(lib, d, {
      name: 'Independent',
      connectionName: 'Independent',
      context: '',
      note: '',
      copy: true,
      separate: true,
      credential: credentialControl(d, true, false).credential,
    })
    const next = await store.act(action)
    const id = next.models[1].id
    const active = draftAfterSave(d, next, id, action)
    assert.equal(active.key, 'temporary-only')
    assert.deepEqual(active.headers, d.headers)
    assert.equal(active.stored, false)
    assert.notEqual(active.connectionId, d.connectionId)
    assert.equal(f.records.size, 1)
    assert.equal((await store.resolve(selected(next))).key, 'demo-secret')
    assert.equal((await store.resolve(selected(next, 1))).key, '')
    assert.deepEqual(selected(next, 1).headers, { 'X-Project': 'lab' })
    assert.doesNotMatch(
      JSON.stringify([action, next, await store.exportData(false), f.disk()]),
      /temporary-only|new-private|original-private|demo-secret/,
    )
  } finally {
    await store.close()
  }
})

test('storage requires a remember flag, and a restarted library contains no test inputs or credential values', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const draft = direct({
    user: 'private question',
    raw: 'private body',
    images: [{ name: 'private.jpg', size: 5, data: 'private image' }],
    headers: { 'X-Trace': 'ok', Authorization: 'Bearer demo-secret', 'x-API-key': 'private header' },
  })
  const snapshot = await store.act({
    op: 'save',
    revision: 0,
    name: 'Small',
    draft,
    note: 'local',
    info: { id: 'small', vision: false },
  })
  assert.equal(snapshot.revision, 1)
  assert.equal(snapshot.models[0].params.temperature, 0)
  assert.equal(snapshot.models[0].info?.vision, false)
  assert.equal(snapshot.connections[0].hasKey, false)
  assert.deepEqual(snapshot.connections[0].headers, { 'X-Trace': 'ok' })
  assert.equal(f.records.size, 0)
  assert.ok(!JSON.stringify(snapshot).includes('demo-secret'))
  assert.doesNotMatch(f.disk()!, /private|demo-secret/)
  snapshot.models[0].params.stream = false
  assert.equal((await store.snapshot()).models[0].params.stream, true)
  await store.close()
  const reopened = await openStore(f.ctx)
  assert.equal((await reopened.snapshot()).models[0].note, 'local')
  assert.equal((await reopened.snapshot()).connections[0].hasKey, false)
})

test('only explicit, matching, current direct drafts receive credentials, including private headers', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(
    store,
    direct({
      listUrl: 'https://api.example.test/list',
      headers: { 'X-Token': 'header-secret', trace: 'visible' },
    }),
  )
  assert.equal(lib.connections[0].hasKey, true)
  assert.doesNotMatch(JSON.stringify(lib) + f.disk(), /demo-secret|header-secret/)
  const draft = selected(lib)
  await store.close()
  const resumed = await openStore(f.ctx)
  const resolved = await resumed.resolve(draft)
  assert.equal(resolved.key, 'demo-secret')
  assert.deepEqual(resolved.headers, { trace: 'visible', 'X-Token': 'header-secret' })
  assert.equal(draft.key, '')
  assert.equal((await resumed.resolve({ ...draft, stored: false })).key, '')
  assert.equal((await resumed.resolve({ ...draft, key: 'temporary' })).key, 'temporary')
  const anonymous = direct({ stored: true, key: '' })
  assert.deepEqual(await resumed.resolve(anonymous), anonymous)
  for (const patch of [
    { revision: undefined },
    { revision: 0 },
    { modelId: 'unknown' },
    { model: 'other' },
    { connectionId: 'unknown' },
    { url: 'https://other.test' },
    { url: 'https://api.example.test/other' },
    { listUrl: 'https://other.test' },
    { provider: 'other' },
    { auth: 'x-api-key' },
    { protocol: 'responses' },
    { exact: true },
  ] as Partial<Draft>[])
    await assert.rejects(resumed.resolve({ ...draft, ...patch }))
  f.records.clear()
  await assert.rejects(resumed.resolve(draft))
})

test('a second model shares the connection and preserves its key until a target change', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const original = await first(store)
  const stale = selected(original)
  const shared = await store.act({
    op: 'save',
    revision: original.revision,
    name: 'large',
    draft: { ...stale, modelId: undefined, model: 'large' },
  })
  assert.equal(shared.models.length, 2)
  assert.equal(shared.connections.length, 1)
  assert.equal((await store.resolve(selected(shared, 1))).key, 'demo-secret')
  await assert.rejects(store.resolve(stale))
  await assert.rejects(store.act({ op: 'save', revision: shared.revision, name: 'stale', draft: stale }))
  await assert.rejects(
    store.act({
      op: 'save',
      revision: shared.revision,
      name: 'renamed',
      draft: { ...selected(shared), url: 'https://new.example.test' },
    }),
    /共享连接/,
  )
  assert.deepEqual(await store.snapshot(), shared)
  assert.equal(f.records.size, 1)
  const edited = await store.act({
    op: 'save',
    revision: shared.revision,
    name: 'renamed',
    confirmShared: true,
    draft: { ...selected(shared), url: 'https://new.example.test' },
  })
  assert.equal(edited.models.length, 2)
  assert.equal(edited.connections.length, 1)
  assert.equal(edited.models[0].id, original.models[0].id)
  assert.equal(edited.connections[0].hasKey, false)
  assert.equal(f.records.size, 0)
  assert.equal((await store.resolve(selected(edited, 1))).key, '')
  await assert.rejects(store.resolve({ ...selected(edited), stored: true }))
})

for (const update of ['address', 'tenant', 'import'] as const) {
  test(`a shared ${update} change invalidates other models' old service metadata only`, async () => {
    const store = await openStore(fixture().ctx)
    try {
      const base = await first(store, direct({ headers: { 'X-Tenant': 'blue' } }))
      const shared = await store.act({
        op: 'save',
        revision: base.revision,
        name: 'Second',
        note: 'keep this note',
        draft: {
          ...selected(base),
          modelId: undefined,
          model: 'second',
          params: { stream: true, maxTokens: 4096 },
        },
        info: { id: 'second', source: 'catalog', context: 8192, vision: true },
      })
      const renamed = await store.act({
        op: 'save',
        revision: shared.revision,
        name: 'Small',
        connectionName: 'Renamed',
        draft: { ...selected(shared), timeout: 45 },
        confirmShared: true,
      })
      assert.equal(renamed.models[1].info?.context, 8192)
      const info = { id: 'small', source: 'catalog', context: 32768 }
      let updated: Library
      if (update === 'import') {
        const data = await store.exportData(false)
        data.connections[0].listUrl = 'https://catalog.example.test/new'
        data.models = [{ ...data.models[0], info }]
        updated = await store.act({ op: 'import', revision: renamed.revision, data, conflict: 'overwrite' })
      } else {
        const patch =
          update === 'address' ? { url: 'https://new.example.test/v1' } : { headers: { 'X-Tenant': 'green' } }
        updated = await store.act({
          op: 'save',
          revision: renamed.revision,
          name: 'Small',
          confirmShared: true,
          draft: { ...selected(renamed), ...patch },
          info,
        })
      }
      assert.deepEqual(updated.models[0].info, info)
      assert.equal(updated.models[1].info, undefined)
      assert.equal(updated.models[1].note, 'keep this note')
      assert.equal(updated.models[1].params.maxTokens, 4096)
      assert.equal(savedDraft(defaults(), updated, updated.models[1].id).visionHint, undefined)
      assert.equal((await store.exportData(false)).models[1].info, undefined)
    } finally {
      await store.close()
    }
  })
}

test('renaming a shared connection never interrupts a queued sibling or changes its credential', async () => {
  const store = await openStore(fixture().ctx)
  const lib = await first(store)
  const shared = await store.act({
    op: 'save',
    revision: 1,
    name: 'Big',
    draft: { ...selected(lib), modelId: undefined, model: 'big' },
  })
  const queued = savedDraft(defaults(), shared, shared.models[1].id)
  const renamed = await store.act({
    op: 'save',
    revision: 2,
    name: 'Small',
    draft: selected(shared),
    connectionName: 'Friendly label',
  })
  assert.equal(renamed.connections[0].name, 'Friendly label')
  assert.equal((await store.resolve(queued)).key, 'demo-secret')
  assert.equal(renamed.connections[0].url, 'https://api.example.test/v1')
})

test('renaming the connection from the save form preserves settings for the selected model and its queued runs', async () => {
  const { prepareSave } = await import('../src/client/save.ts')
  const store = await openStore(fixture().ctx)
  const lib = await first(store)
  const queued = savedDraft(defaults(), lib, lib.models[0].id)
  const { action } = prepareSave(lib, queued, {
    name: 'Small',
    connectionName: 'Alternate label',
    note: '',
    context: '',
    copy: false,
    separate: false,
    credential: 'keep',
  })
  const renamed = await store.act(action)
  assert.equal(renamed.connections[0].name, 'Alternate label')
  assert.deepEqual(renamed.models, lib.models)
  assert.equal((await store.resolve(queued)).key, 'demo-secret')
})

test('the host rejects unconfirmed credential changes and a copy that modifies the original connection', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  const draft = { ...selected(lib), modelId: undefined, model: 'big' }
  const action = { op: 'save' as const, revision: 1, name: 'Big', draft }
  await assert.rejects(store.act({ ...action, clearKey: true }), /共享连接/)
  await assert.rejects(
    store.act({ ...action, draft: { ...draft, key: 'new-secret' }, remember: true }),
    /共享连接/,
  )
  await assert.rejects(store.act({ ...action, draft: { ...draft, timeout: 22 } }), /共享连接/)
  assert.deepEqual(await store.snapshot(), lib)
  assert.equal(f.records.size, 1)
  assert.equal((await store.resolve(selected(lib))).key, 'demo-secret')
})

test('saving a model on its own connection leaves the original address, jobs and remembered key in place', async () => {
  const { prepareSave } = await import('../src/client/save.ts')
  const store = await openStore(fixture().ctx)
  const lib = await first(store)
  const shared = await store.act({
    op: 'save',
    revision: 1,
    name: 'Second',
    draft: { ...selected(lib), modelId: undefined, model: 'next' },
  })
  const queued = savedDraft(defaults(), shared, shared.models[1].id)
  const { action } = prepareSave(
    shared,
    { ...selected(shared), url: 'https://split.example.test' },
    {
      name: 'Small',
      connectionName: 'New location',
      context: '',
      note: 'separate',
      separate: true,
      copy: false,
      credential: 'keep',
    },
  )
  const next = await store.act(action)
  assert.equal(next.models.length, 2)
  assert.equal(next.connections.length, 2)
  assert.equal(next.models[0].id, lib.models[0].id)
  assert.notEqual(next.models[0].connectionId, next.models[1].connectionId)
  assert.equal((await store.resolve(queued)).key, 'demo-secret')
  assert.equal((await store.resolve(selected(next))).key, '')
  assert.equal(next.connections[0].url, 'https://api.example.test/v1')
  assert.equal(next.connections[1].url, 'https://split.example.test')
})

test('a saved job survives unrelated template edits, while old clients and writes still check the library revision', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  const draft = savedDraft(defaults(), lib, lib.models[0].id)
  const next = await store.act({ op: 'template', revision: lib.revision, template })
  assert.equal((await store.resolve(draft)).key, 'demo-secret')
  await assert.rejects(store.resolve(selected(lib)), /配置已更改/)
  await assert.rejects(store.act({ op: 'save', revision: next.revision, name: 'Old', draft }), /配置已更改/)
  await assert.rejects(store.act({ op: 'defaults', revision: lib.revision }), /配置已更改/)
  assert.doesNotMatch(JSON.stringify([lib, draft]), /binding|cred-|demo-secret/)
  await store.close()
  const reopened = await openStore(f.ctx)
  assert.equal((await reopened.resolve(draft)).key, 'demo-secret')
})

test('editing one model leaves another on the same connection runnable and invalidates only the edited job', async () => {
  const store = await openStore(fixture().ctx)
  const lib = await first(store)
  const small = savedDraft(defaults(), lib, lib.models[0].id)
  const shared = await store.act({
    op: 'save',
    revision: lib.revision,
    name: 'Large',
    draft: { ...small, modelId: undefined, model: 'large' },
  })
  const large = savedDraft(defaults(), shared, shared.models[1].id)
  const changed = await store.act({
    op: 'save',
    revision: shared.revision,
    name: 'Large',
    draft: { ...large, params: { ...large.params, maxTokens: 64 } },
  })
  assert.equal((await store.resolve(small)).key, 'demo-secret')
  await assert.rejects(store.resolve(large), /配置已更改/)
  await assert.rejects(store.resolve({ ...large, revision: changed.revision }), /配置已更改/)
  assert.equal((await store.resolve(savedDraft(defaults(), changed, large.modelId!))).params.maxTokens, 64)
})

test('connection-only drafts survive model edits, then reject changed connections and credential rotations', async () => {
  const { connectionDraft } = await import('../src/shared/jobs.ts')
  const store = await openStore(fixture().ctx)
  const lib = await first(store)
  const model = savedDraft(defaults(), lib, lib.models[0].id)
  const connection = connectionDraft(defaults(), lib, lib.connections[0])
  const edited = await store.act({ op: 'save', revision: lib.revision, name: 'Updated', draft: model })
  assert.equal((await store.resolve(connection)).key, 'demo-secret')
  const job = savedDraft(defaults(), edited, model.modelId!)
  const rotated = await store.act({
    op: 'save',
    revision: edited.revision,
    name: 'Updated',
    draft: { ...job, key: 'new-secret' },
    remember: true,
  })
  await assert.rejects(store.resolve(connection), /配置已更改/)
  await assert.rejects(store.resolve(job), /配置已更改/)
  const newJob = savedDraft(defaults(), rotated, model.modelId!)
  assert.equal((await store.resolve(newJob)).key, 'new-secret')
  const newConnection = connectionDraft(defaults(), rotated, rotated.connections[0])
  const changed = await store.act({
    op: 'save',
    revision: rotated.revision,
    name: 'Updated',
    draft: { ...newJob, timeout: 30 },
  })
  await assert.rejects(store.resolve(newJob), /配置已更改/)
  await assert.rejects(store.resolve({ ...newConnection, revision: changed.revision }), /配置已更改/)
  assert.doesNotMatch(JSON.stringify(await store.exportData(false)), /recordVersion|binding|cred-|new-secret/)
})

test('saved DSH jobs survive preference changes and stop on model edits', async () => {
  const store = await openStore(fixture().ctx)
  const lib = await first(store, direct({ provider: 'managed', url: '' }))
  const draft = savedDraft(defaults(), lib, lib.models[0].id)
  const pinned = await store.act({ op: 'defaults', revision: lib.revision, model: draft.modelId })
  assert.deepEqual(await store.resolve(draft), draft)
  const changed = await store.act({
    op: 'save',
    revision: pinned.revision,
    name: 'Small',
    draft: { ...draft, revision: pinned.revision, params: { ...draft.params, maxTokens: 24 } },
  })
  await assert.rejects(store.resolve({ ...draft, revision: changed.revision }), /配置已更改/)
})

test('DSH models save only provider data, and missing references never create new records', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const saved = await first(store, direct({ provider: 'managed', url: '' }))
  assert.deepEqual(saved.connections, [])
  assert.equal(saved.models[0].provider, 'managed')
  assert.equal(saved.models[0].connectionId, undefined)
  assert.equal(f.records.size, 0)
  assert.deepEqual(await store.resolve(selected(saved)), selected(saved))
  await assert.rejects(store.resolve({ ...selected(saved), provider: 'replaced' }))
  for (const patch of [{ connectionId: 'other/reference' }, { modelId: 'absent' }]) {
    await assert.rejects(store.act({ op: 'save', revision: saved.revision, name: 'bad', draft: direct(patch) }))
  }
  assert.deepEqual(await store.snapshot(), saved)
})

test('same-revision saves are serialized and the queue survives a rejection', async () => {
  const store = await openStore(fixture().ctx)
  const outcomes = await Promise.allSettled([first(store), first(store)])
  assert.deepEqual(
    outcomes.map((x) => x.status),
    ['fulfilled', 'rejected'],
  )
  const lib = await store.snapshot()
  assert.equal(lib.revision, 1)
  const updated = await store.act({
    op: 'save',
    revision: 1,
    name: 'New',
    draft: selected(lib),
    clearKey: true,
  })
  assert.equal(updated.connections[0].hasKey, false)
  assert.equal(updated.revision, 2)
})

test('failed credential writes and failed commits preserve the last good binding and do not expose errors containing secrets', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const original = await first(store)
  const rotate = () =>
    store.act({
      op: 'save',
      revision: 1,
      remember: true,
      name: 'New',
      draft: { ...selected(original), key: 'next-key' },
    })
  for (const failure of ['remember', 'write'] as const) {
    f.fail[failure] = true
    await assert.rejects(rotate(), (error) => error instanceof Error && !error.message.includes('demo-secret'))
    f.fail[failure] = false
    assert.deepEqual(await store.snapshot(), original)
    assert.equal((await store.resolve(selected(original))).key, 'demo-secret')
    assert.equal(f.records.size, 1)
  }
  const changed = await rotate()
  assert.equal((await store.resolve(selected(changed))).key, 'next-key')
  await assert.rejects(store.resolve(selected(original)))
  assert.equal(f.records.size, 1)
})

test('new JSON defaults and existing mixed-mode templates survive restart and portable export together', async () => {
  const { startingDraft } = await import('../src/client/consoleState.ts')
  const f = fixture()
  const store = await openStore(f.ctx)
  const saved = await store.act({ op: 'template', template, revision: 0 })
  await store.act({ op: 'defaults', template: 'builtin-json-ok', revision: saved.revision })
  await store.close()
  const reopened = await openStore(f.ctx)
  try {
    const snapshot = await reopened.snapshot()
    const active = startingDraft(snapshot, false)
    assert.equal(active.userMode, 'json')
    assert.deepEqual(JSON.parse(active.user), { instruction: '请只回复 OK' })
    const exported = await reopened.exportData(true)
    assert.deepEqual(exported.templates, saved.templates)
    assert.equal(exported.templates.length, 1)
    const old = await reopened.act({
      op: 'defaults',
      template: saved.templates[0].id,
      revision: snapshot.revision,
    })
    const restored = startingDraft(old, false)
    assert.equal(restored.userMode, 'json')
    assert.equal(restored.systemMode, 'text')
    assert.equal(restored.system, 'be brief')
    assert.equal(restored.user, '{"q":0}')
  } finally {
    await reopened.close()
  }
})

test('custom templates and complete default preferences survive restart and are cleared on deletion', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  const builtin = await store.act({ op: 'defaults', revision: lib.revision, template: 'builtin-ok' })
  assert.equal(builtin.defaultTemplate, 'builtin-ok')
  const created = await store.act({ op: 'template', revision: builtin.revision, template })
  const id = created.templates[0].id
  assert.ok(id)
  const updated = await store.act({
    op: 'template',
    revision: created.revision,
    template: { ...template, id, name: 'Renamed' },
  })
  assert.deepEqual(updated.templates, [{ ...template, id, name: 'Renamed' }])
  const model = lib.models[0].id
  const saved = await store.act({ op: 'defaults', revision: updated.revision, model, template: id })
  await store.close()
  const resumed = await openStore(f.ctx)
  const restored = await resumed.snapshot()
  assert.equal(restored.defaultModel, model)
  assert.equal(restored.defaultTemplate, id)
  assert.equal(restored.templates[0].userMode, 'json')
  await assert.rejects(resumed.act({ op: 'defaults', revision: saved.revision, template: 'unknown' }))
  await assert.rejects(
    resumed.act({ op: 'delete', revision: saved.revision, kind: 'connections', id: lib.connections[0].id }),
  )
  const noTemplate = await resumed.act({ op: 'delete', revision: saved.revision, kind: 'templates', id })
  assert.equal(noTemplate.defaultTemplate, undefined)
  assert.equal(noTemplate.defaultModel, model)
  const noModel = await resumed.act({ op: 'delete', revision: noTemplate.revision, kind: 'models', id: model })
  assert.equal(noModel.defaultModel, undefined)
  assert.equal(noModel.connections[0].hasKey, true)
  const empty = await resumed.act({
    op: 'delete',
    revision: noModel.revision,
    kind: 'connections',
    id: lib.connections[0].id,
  })
  assert.deepEqual(empty.connections, [])
  assert.equal(f.records.size, 0)
})

test('cleanup failure reports the committed change, detaches immediately, and retries on the next edit after restart', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  f.fail.remove = true
  await assert.rejects(
    store.act({ op: 'save', revision: 1, draft: selected(lib), name: 'Cleared', clearKey: true }),
    /已保存/,
  )
  const cleared = await store.snapshot()
  assert.equal(cleared.connections[0].hasKey, false)
  assert.equal(cleared.revision, 2)
  await assert.rejects(store.resolve(selected(lib)))
  await store.close()
  f.fail.remove = false
  const restarted = await openStore(f.ctx)
  await restarted.act({ op: 'defaults', revision: 2 })
  assert.equal(f.records.size, 0)
})

test('portable data is allowlisted, excludes credentials, raw input and preferences, and requires opt-in for templates', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(
    store,
    direct({
      url: 'https://api.example.test/v1?api-version=2025&api_key=demo-secret#demo-secret',
      listUrl: 'https://api.example.test/models?sig=demo-secret',
      headers: { 'X-Trace': 'ok', Cookie: 'demo-secret', 'X-Private-Key': 'demo-secret' },
      params: {
        stream: false,
        includeUsage: false,
        temperature: 0,
        extra: { seed: 17, nested: [{ token: 'demo-secret' }], messages: [{ content: 'test-data' }] },
      },
      raw: 'test-data',
      user: 'test-data',
      system: 'test-data',
    }),
  )
  assert.doesNotMatch(JSON.stringify(lib) + f.disk(), /demo-secret|test-data/)
  const withTemplate = await store.act({ op: 'template', revision: 1, template })
  await store.act({
    op: 'defaults',
    revision: 2,
    model: lib.models[0].id,
    template: withTemplate.templates[0].id,
  })
  const data = await store.exportData(false)
  assert.equal(data.schemaVersion, 1)
  assert.deepEqual(Object.keys(data).sort(), ['connections', 'models', 'schemaVersion'])
  assert.deepEqual(data.connections[0].headers, { 'X-Trace': 'ok' })
  assert.equal(data.connections[0].url, 'https://api.example.test/v1?api-version=2025')
  assert.equal(data.connections[0].listUrl, 'https://api.example.test/models')
  assert.equal(data.models[0].params.extra.seed, 17)
  assert.equal(data.models[0].params.includeUsage, false)
  assert.equal(data.models[0].params.temperature, 0)
  assert.doesNotMatch(JSON.stringify(data), /demo-secret|test-data|hasKey|binding|cred-|JSON example/)
  assert.deepEqual((await store.exportData(true)).templates, withTemplate.templates)
  data.models[0].params.stream = true
  assert.equal((await store.snapshot()).models[0].params.stream, false)
})

test('import never grants credential access from JSON or from an existing unlisted connection', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  const source = await store.exportData(false)
  const connection = {
    ...source.connections[0],
    id: 'other',
    name: 'Imported',
    key: 'fake',
    hasKey: true,
    binding: [...f.records.keys()][0].split('/')[1],
    headers: { Authorization: 'fake' },
  }
  const model = { ...source.models[0], id: 'otherModel', name: 'Other model', connectionId: connection.id }
  const data = { schemaVersion: 1, connections: [connection], models: [model] }
  const imported = await store.act({ op: 'import', conflict: 'skip', revision: 1, data })
  assert.equal(imported.connections.length, 2)
  assert.equal(imported.connections[1].hasKey, false)
  assert.deepEqual(imported.connections[1].headers, {})
  assert.doesNotMatch(JSON.stringify(imported), /fake|cred-/)
  await assert.rejects(store.resolve({ ...selected(imported, 1), stored: true }))
  assert.equal((await store.resolve(selected(imported))).key, 'demo-secret')
  for (const invalid of [
    { ...data, schemaVersion: 2 },
    { ...data, connections: [connection, connection] },
    { ...data, connections: [], models: [{ ...model, connectionId: lib.connections[0].id }] },
    { ...data, connections: [{ ...connection, url: 'https://user:pass@example.test' }] },
    { ...data, models: [{ ...model, provider: 'ambiguous' }] },
  ])
    await assert.rejects(store.act({ op: 'import', conflict: 'overwrite', revision: 2, data: invalid }))
  assert.deepEqual(await store.snapshot(), imported)
})

test('import skips dependents of skipped connections, copies graphs and clears overwritten bindings even for a name collision', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(store)
  await store.act({ op: 'template', revision: 1, template })
  const data = await store.exportData(true)
  data.connections[0].url = 'https://import.example.test/v1'
  data.connections[0].id = 'different-id'
  data.models[0].connectionId = 'different-id'
  data.templates[0].user = 'new text'
  data.models.push({ ...data.models[0], id: 'new-model', name: 'Additional' })
  const skipped = await store.act({ op: 'import', revision: 2, data, conflict: 'skip' })
  assert.deepEqual(skipped.connections, lib.connections)
  assert.deepEqual(skipped.models, lib.models)
  assert.equal(skipped.templates[0].user, template.user)
  const copied = await store.act({ op: 'import', revision: skipped.revision, data, conflict: 'copy' })
  assert.equal(copied.connections.length, 2)
  assert.equal(copied.models.length, 3)
  assert.equal(copied.templates.length, 2)
  assert.notEqual(copied.connections[1].name, copied.connections[0].name)
  assert.equal(copied.models[1].connectionId, copied.connections[1].id)
  assert.equal(copied.models[2].connectionId, copied.connections[1].id)
  assert.equal(copied.connections[1].hasKey, false)
  assert.equal((await store.resolve(selected(copied))).key, 'demo-secret')
  data.models.pop()
  const overwritten = await store.act({ op: 'import', revision: copied.revision, data, conflict: 'overwrite' })
  assert.equal(overwritten.connections[0].id, lib.connections[0].id)
  assert.equal(overwritten.connections[0].url, 'https://import.example.test/v1')
  assert.equal(overwritten.connections[0].hasKey, false)
  assert.equal(overwritten.templates[0].user, 'new text')
  assert.equal(overwritten.models[0].connectionId, lib.connections[0].id)
  assert.equal(f.records.size, 0)
})

test('deleting the first model from a legacy library freezes visible group order before removal', async () => {
  const old = {
    revision: 7,
    templates: [],
    connections: ['A', 'B', 'C'].map((id) => ({
      id,
      name: id,
      protocol: 'chat',
      url: 'https://example.test/v1',
      timeout: 120,
      headers: {},
    })),
    models: ['A1', 'B1', 'C1', 'A2'].map((id) => ({
      id,
      model: id,
      name: id,
      connectionId: id[0],
      params: { stream: true },
    })),
  }
  for (const modelOrder of [undefined, ['B1', 'A1', 'C1', 'A2']]) {
    const f = fixture(JSON.stringify({ ...old, modelOrder }))
    const store = await openStore(f.ctx)
    const before = modelOrder ? ['B', 'A', 'C'] : ['A', 'B', 'C']
    const removed = await store.act({ op: 'delete', kind: 'models', id: 'A1', revision: 7 })
    assert.deepEqual(
      removed.groupOrder,
      before.map((id) => `connection:${id}`),
    )
    await store.close()
    const reopened = await openStore(f.ctx)
    assert.deepEqual((await reopened.snapshot()).groupOrder, removed.groupOrder)
    const last = await reopened.act({ op: 'delete', kind: 'models', id: 'A2', revision: removed.revision })
    assert.deepEqual(last.groupOrder, ['connection:B', 'connection:C'])
    await reopened.close()
  }
})

test('catalog display order survives restart without granting catalog IDs access to saved order or exports', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const saved = await first(store)
  const ids = ['two', 'one'].map((id) => `dsh:${JSON.stringify(['office', id])}`)
  const revision = saved.revision
  await assert.rejects(
    store.act({ op: 'reorder', kind: 'models', revision, ids: [...saved.modelOrder!, ...ids] }),
    /顺序/,
  )
  await assert.rejects(store.act({ op: 'reorderCatalog', revision, ids: [ids[0], ids[0]] }), /顺序/)
  await assert.rejects(store.act({ op: 'reorderCatalog', revision, ids: [saved.models[0].id] }), /顺序/)
  const ordered = await store.act({ op: 'reorderCatalog', revision, ids })
  assert.deepEqual(ordered.models, saved.models)
  assert.deepEqual(ordered.connections, saved.connections)
  assert.equal('catalogOrder' in (await store.exportData(true)), false)
  await store.close()
  const reopened = await openStore(f.ctx)
  assert.deepEqual((await reopened.snapshot()).catalogOrder, ids)
  await reopened.close()
})

test('new models and connections are added first while edits keep their place, and reorder persists across restart', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const one = await first(store)
  const second = await store.act({
    op: 'save',
    revision: one.revision,
    name: 'Second',
    draft: { ...selected(one), modelId: undefined, model: 'second' },
  })
  assert.deepEqual(second.modelOrder, [second.models[1].id, one.models[0].id])
  const third = await store.act({
    op: 'save',
    revision: second.revision,
    name: 'Third',
    draft: {
      ...selected(second),
      modelId: undefined,
      connectionId: undefined,
      model: 'third',
      url: 'https://other.example.test/v1',
    },
  })
  assert.deepEqual(third.modelOrder, [third.models[2].id, second.models[1].id, one.models[0].id])
  assert.equal(third.groupOrder?.length, 2)
  const edit = await store.act({
    op: 'save',
    revision: third.revision,
    name: 'Renamed',
    draft: selected(third, 2),
    note: 'edited',
  })
  assert.deepEqual(edit.modelOrder, third.modelOrder)
  const reordered = await store.act({
    op: 'reorder',
    kind: 'models',
    revision: edit.revision,
    ids: [edit.models[0].id, edit.models[2].id, edit.models[1].id],
  })
  assert.deepEqual(reordered.modelOrder, [edit.models[0].id, edit.models[2].id, edit.models[1].id])
  const groups = await store.act({
    op: 'reorder',
    kind: 'groups',
    revision: reordered.revision,
    ids: ['connection:missing', ...(reordered.groupOrder ?? []).slice(1), reordered.groupOrder?.[0] ?? ''],
  })
  assert.deepEqual(groups.groupOrder, [reordered.groupOrder![1], reordered.groupOrder![0]])
  await assert.rejects(
    store.act({ op: 'reorder', kind: 'models', revision: groups.revision, ids: ['missing'] }),
    /顺序/,
  )
  const removed = await store.act({
    op: 'delete',
    kind: 'models',
    revision: groups.revision,
    id: groups.models[1].id,
  })
  assert.equal(removed.modelOrder?.includes(groups.models[1].id), false)
  await store.close()
  const reopened = await openStore(f.ctx)
  try {
    const restored = await reopened.snapshot()
    assert.deepEqual(restored.modelOrder, removed.modelOrder)
    assert.deepEqual(restored.groupOrder, removed.groupOrder)
    assert.equal(restored.models.length, 2)
  } finally {
    await reopened.close()
  }
})

test('credentials in custom header values, tool options and URLs stay out of configuration', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  const lib = await first(
    store,
    direct({
      url: 'https://api.example.test/v1?session=demo-secret&region=us',
      headers: { 'X-Internal': 'Bearer demo-secret', 'X-Custom': 'demo-secret', 'X-Trace': 'public' },
      params: {
        stream: true,
        schema: { type: 'object', properties: { token: { type: 'string' } } },
        tools: [{ type: 'function', function: { name: 'example' }, options: { apiKey: 'demo-secret' } }],
        extra: { max_tokens: 5, nested: { key: 'demo-secret' } },
      },
    }),
  )
  assert.deepEqual(lib.connections[0].headers, { 'X-Trace': 'public' })
  assert.equal(lib.connections[0].url, 'https://api.example.test/v1?region=us')
  assert.equal(lib.models[0].params.schema?.properties.token.type, 'string')
  assert.equal(lib.models[0].params.extra?.max_tokens, 5)
  assert.doesNotMatch(
    JSON.stringify(lib) + f.disk() + JSON.stringify(await store.exportData(true)),
    /demo-secret/,
  )
  const live = await store.resolve(selected(lib))
  assert.equal(live.headers['X-Custom'], 'demo-secret')
  assert.equal(live.headers['X-Internal'], 'Bearer demo-secret')
})

test('malformed save actions cannot create records or fall back to another endpoint', async () => {
  const f = fixture()
  const store = await openStore(f.ctx)
  for (const invalid of [
    { url: 'https:relative' },
    { key: 123 },
    { timeout: 3601 },
    { model: ' ' },
    { headers: { Bad: 'line\nbreak' } },
  ]) {
    await assert.rejects(
      store.act({ op: 'save', revision: 0, name: 'Bad', draft: direct(invalid as Partial<Draft>) }),
    )
  }
  assert.equal((await store.snapshot()).revision, 0)
  assert.equal(f.records.size, 0)
})
