import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { apply } from '../../src/host/index.ts'
import { defaults } from '../../src/shared/defaults.ts'
import { savedDraft } from '../../src/shared/jobs.ts'
import { frames } from '../../src/client/api.ts'
import { afterReorder, modelGroups, treeReorder } from '../../src/client/consoleState.ts'
import { prepareSave } from '../../src/client/save.ts'
import { detailResult } from '../../src/client/overlays.ts'
import { contextAction } from '../../src/client/contextWindow.ts'
import type { Dict, Draft, Library, Protocol } from '../../src/shared/types.ts'

// No personal account, managed provider or DSH installation is needed here.
async function host(services: Dict = {}) {
  const routes = new Map<string, (req: Request) => Promise<Response>>()
  const release: Function[] = []
  let state: any, record: any
  const ctx = {
    connection: {
      fetch: {
        register(route: Dict) {
          routes.set(route.path, route.fetch)
        },
      },
    },
    effect(fn: Function) {
      release.push(fn())
    },
    storageDomain: {
      open: async (spec: Dict) => {
        state ??= spec.global.initial
        return {
          global: {
            get: () => state,
            set: async (s: unknown) => {
              state = spec.global.schema.parse(s)
            },
          },
          close: async () => {},
        }
      },
    },
    credentials: {
      modifyRecord: async (_: string, mutate: Function) => {
        record = await mutate(record)
      },
      readRecord: async () => record,
      deleteRecord: async () => {
        record = undefined
      },
    },
    get: (name: string) => services[name],
  }
  await apply(ctx)
  const post = async (path: string, data: unknown) => {
    const route = routes.get(`/api/model-api-test/${path}`)!
    return route(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      }),
    )
  }
  return {
    post,
    async close() {
      for (const fn of release) await fn()
    },
  }
}

test('mixed tree drops keep saved, preset and live catalog orders independent through the host', async (t) => {
  const { post, close } = await host({
    modelController: {
      catalog: async () => ({ groups: [{ id: 'office', models: [{ id: 'one' }, { id: 'two' }] }] }),
    },
  })
  t.after(close)
  const catalog = await (await post('catalog', {})).json()
  const send = async (body: unknown): Promise<Library> => {
    const response = await post('library', body)
    const data = await response.json()
    assert.equal(response.status, 200, data.error)
    return data
  }
  const base = { ...defaults(), url: 'https://example.test/v1', model: 'a1' }
  let lib = await send({ op: 'save', revision: 0, draft: base, name: 'A1', connectionName: 'A' })
  const a = lib.connections[0].id
  for (const draft of [
    { ...base, provider: 'office', model: 'one' },
    { ...base, model: 'a2', connectionId: a },
    { ...base, provider: 'office', model: 'two' },
  ])
    lib = await send({ op: 'save', revision: lib.revision, name: draft.model, draft })
  const [a1, p1, a2, p2] = lib.models.map((m) => m.id)
  const groups = () => modelGroups(lib, catalog, (zh) => zh)
  const draft = {
    ...savedDraft(defaults(), lib, a1),
    user: 'unsaved',
    params: { stream: false, maxTokens: 42 },
  }
  let active = draft as Draft
  async function move(kind: 'models' | 'groups', id: string, before: string) {
    const action = treeReorder(lib, groups(), { kind, id }, { kind, id: before, after: false })
    assert.ok(action)
    lib = await send(action)
    active = afterReorder(active, action.revision, lib)
  }
  const [preset, direct, live] = groups()
  assert.deepEqual(lib.modelOrder, [p2, a2, p1, a1])
  await move('groups', live.id, preset.id)
  await move('models', a1, a2)
  assert.deepEqual(lib.modelOrder, [p2, a1, p1, a2])
  await move('models', p1, p2)
  const [one, two] = live.items.map((m) => m.id)
  await move('models', two, one)
  lib = await send({})
  assert.deepEqual(lib.modelOrder, [p1, a1, p2, a2])
  assert.deepEqual(lib.groupOrder, [live.id, preset.id, direct.id])
  assert.deepEqual(
    groups().map((g) => g.items.map((m) => m.id)),
    [
      [two, one],
      [p1, p2],
      [a1, a2],
    ],
  )
  assert.deepEqual(active, { ...draft, revision: lib.revision })
  assert.equal(afterReorder(draft, lib.revision, lib), draft)
  const fields = {
    copy: false,
    separate: false,
    credential: 'keep' as const,
    name: 'Edited',
    connectionName: 'A',
    note: '',
    context: '',
  }
  const stale = await post('library', prepareSave(lib, draft, fields).action)
  assert.equal(stale.status, 400)
  const saved = await send(prepareSave(lib, active, fields).action)
  assert.equal(saved.models[0].params.maxTokens, 42)
  assert.equal(saved.models[0].connectionId, a)
  assert.deepEqual(saved.catalogOrder, [two, one])
  assert.deepEqual(saved.modelOrder, lib.modelOrder)
  assert.deepEqual(saved.groupOrder, lib.groupOrder)
})

test('the DSH catalog exposes available windows without resolving every model or inferring missing values', async (t) => {
  const { post, close } = await host({
    modelController: {
      catalog: async () => ({
        groups: [
          {
            id: 'office',
            models: [
              { id: 'known', context: { contextWindow: 1048576 } },
              { id: 'other', context: { contextWindow: -1 } },
              { id: 'unknown' },
            ],
          },
        ],
      }),
    },
  })
  t.after(close)
  const resp = await post('catalog', {})
  assert.equal(resp.status, 200)
  const list = await resp.json()
  assert.deepEqual(
    list.map((m: Dict) => m.context),
    [1048576, undefined, undefined],
  )
})

test('a DSH model resolved under a canonical ID keeps the selected route and its local window', async (t) => {
  const { post, close } = await host({
    modelController: { catalog: async () => ({ groups: [{ id: 'office', models: [{ id: 'alias' }] }] }) },
    llm: {
      resolveModelInfo: async () => ({
        id: 'canonical-id',
        name: 'Display',
        context: { contextWindow: 1048576 },
      }),
    },
  })
  t.after(close)
  const draft = { ...defaults(), provider: 'office', model: 'alias' }
  const lib: Library = await (
    await post('library', {
      op: 'save',
      revision: 0,
      name: 'Saved',
      draft,
      info: { id: 'alias', localContext: 262144 },
    })
  ).json()
  const current = savedDraft(defaults(), lib, lib.models[0].id)
  const response = await post('models', { draft: current, detail: true })
  assert.equal(response.status, 200)
  const [fresh] = await response.json()
  const result = detailResult(lib.models[0].info, fresh)
  assert.equal(result.info?.localContext, 262144)
  assert.equal(result.info?.context, 1048576)
  assert.equal(result.info?.name, 'Display')
  const updated = await post('library', contextAction(current, lib, result.info, 131072))
  assert.equal(updated.status, 200)
  const [saved] = (await updated.json()).models
  assert.equal(saved.model, 'alias')
  assert.deepEqual(saved.info, { id: 'alias', context: 1048576, localContext: 131072 })
})

const samples: Record<Protocol, { path: string; body: Dict; events: Dict[] }> = {
  chat: {
    path: '/v1/chat/completions',
    body: { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] },
    events: [{ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] }],
  },
  responses: {
    path: '/v1/responses',
    body: {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
    },
    events: [
      { type: 'response.output_text.delta', delta: 'OK' },
      { type: 'response.completed', response: { status: 'completed' } },
    ],
  },
  messages: {
    path: '/v1/messages',
    body: { type: 'message', content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn' },
    events: [
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
      { type: 'message_stop' },
    ],
  },
  dashscope: {
    path: '/api/v1/services/aigc/text-generation/generation',
    body: { output: { text: 'OK', finish_reason: 'stop' } },
    events: [
      { output: { choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] } },
    ],
  },
}

for (const protocol of Object.keys(samples) as Protocol[])
  for (const stream of [true, false]) {
    test(`${protocol} ${stream ? 'stream' : 'JSON'}: preview and one real loopback POST agree across client and host`, async (t) => {
      const { post, close } = await host()
      t.after(close)
      const sample = samples[protocol]
      const seen: Dict[] = []
      const server = createServer(async (req, res) => {
        let data = ''
        for await (const chunk of req) data += chunk
        seen.push({ path: req.url, method: req.method, headers: req.headers, body: JSON.parse(data) })
        if (stream) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          for (const event of sample.events) res.write(`data: ${JSON.stringify(event)}\n\n`)
          res.end(protocol === 'chat' ? 'data: [DONE]\n\n' : '')
        } else {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(sample.body))
        }
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => {
        server.closeAllConnections()
        server.close()
      })
      const url = `http://127.0.0.1:${(server.address() as any).port}`
      const draft: Draft = { ...defaults(), protocol, model: 'demo', url, params: { temperature: 0, stream } }
      const preview = await (await post('preview', { draft })).json()
      assert.equal(preview.url, url + sample.path)
      assert.equal(seen.length, 0)
      const pieces: string[] = []
      const outcome = await frames(await post('run', { draft, id: 'r1' }), 'r1', (p) => {
        if (p.type === 'text') pieces.push(p.value)
      })
      assert.equal(seen.length, 1)
      assert.equal(seen[0].method, 'POST')
      assert.equal(seen[0].path, sample.path)
      assert.deepEqual(seen[0].body, preview.body)
      assert.deepEqual(outcome.request, preview)
      assert.equal(outcome.status, 'success')
      assert.equal(outcome.text, 'OK')
      assert.equal(outcome.streamed, stream)
      assert.equal(outcome.answer !== undefined, stream)
      assert.deepEqual(pieces, stream ? ['OK'] : [])
      assert.equal(seen[0].headers.authorization, undefined)
      assert.equal(seen[0].headers['x-api-key'], undefined)
      if (protocol === 'dashscope')
        assert.equal(seen[0].headers['x-dashscope-sse'], stream ? 'enable' : undefined)
      else assert.equal(seen[0].body.stream, stream)
    })
  }

test('successful chat and missing detail use separate routes; a fallback result can be saved and exported', async (t) => {
  const { post, close } = await host()
  t.after(close)
  const calls: string[] = []
  const server = createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`)
    if (req.method === 'POST') return res.end(JSON.stringify(samples.chat.body))
    if (req.url === '/v1/models/demo') return res.writeHead(404).end('private body')
    res.end(JSON.stringify({ data: [{ id: 'demo', max_model_len: 262144, max_position_embeddings: 524288 }] }))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const draft = {
    ...defaults(),
    url: `http://127.0.0.1:${addr.port}/v1`,
    model: 'demo',
    params: { stream: false },
  }
  const response = await frames(await post('run', { id: 'test', draft }), 'test', () => {})
  assert.equal(response.http, 200)
  assert.equal(response.text, 'OK')
  const lookup = await post('models', { draft, detail: true })
  assert.equal(lookup.status, 200)
  const [info] = await lookup.json()
  assert.deepEqual(info, { id: 'demo', source: 'catalog', context: 262144, maxPositionEmbeddings: 524288 })
  const saved = await post('library', { op: 'save', name: 'demo', revision: 0, draft, info })
  assert.equal(saved.status, 200)
  assert.deepEqual((await (await post('export', {})).json()).models[0].info, info)
  assert.deepEqual(calls, ['POST /v1/chat/completions', 'GET /v1/models/demo', 'GET /v1/models'])
})

test('a custom cross-origin catalog receives no credentials on either lookup and returns scrubbed metadata', async (t) => {
  const { post, close } = await host()
  t.after(close)
  const calls: Dict[] = []
  const server = createServer((req, res) => {
    calls.push({ url: req.url, headers: req.headers })
    if (calls.length === 1) return res.writeHead(405).end()
    res.end(JSON.stringify({ data: [{ id: 'demo', name: 'test-private-value' }, { id: 'other' }] }))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const draft = {
    ...defaults(),
    url: 'https://unused.invalid/v1',
    model: 'demo',
    listUrl: `http://127.0.0.1:${addr.port}/catalog?tenant=one`,
    key: 'test-private-value',
    headers: { 'x-tenant': 'private' },
  }
  const lookup = await post('models', { draft, detail: true })
  assert.equal(lookup.status, 200)
  assert.deepEqual(await lookup.json(), [{ id: 'demo', name: '[redacted]', source: 'catalog' }])
  assert.deepEqual(
    calls.map((c) => c.url),
    ['/catalog/demo?tenant=one', '/catalog?tenant=one'],
  )
  for (const call of calls) {
    assert.equal(call.headers.authorization, undefined)
    assert.equal(call.headers['x-tenant'], undefined)
  }
})

test('a saved target resolves an opt-in key only for its approved URL and revision', async (t) => {
  const { post, close } = await host()
  t.after(close)
  const secrets: string[] = []
  const server = createServer((req, res) => {
    secrets.push(req.headers.authorization ?? '')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(samples.chat.body))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  const draft = { ...defaults(), url, model: 'demo', key: 'test-private-value', user: 'my private question' }
  const saved: Library = await (
    await post('library', { op: 'save', revision: 0, draft, name: 'demo', remember: true })
  ).json()
  assert.doesNotMatch(JSON.stringify(saved), /test-private-value|my private question/)
  const selected = savedDraft(defaults(), saved, saved.models[0].id)
  const response = await post('run', { id: 'a', draft: selected })
  assert.doesNotMatch(await response.text(), /test-private-value/)
  assert.deepEqual(secrets, ['Bearer test-private-value'])
  assert.equal((await post('run', { id: 'b', draft: { ...selected, url: url + '/other' } })).status, 400)
  assert.equal(
    (await post('library', { op: 'save', revision: 1, draft: selected, name: 'changed', clearKey: true }))
      .status,
    200,
  )
  assert.equal((await post('run', { id: 'c', draft: selected })).status, 400)
  assert.equal(secrets.length, 1)
})
