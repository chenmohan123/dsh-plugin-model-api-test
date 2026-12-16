import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { apply } from '../../src/host/index.ts'
import { defaults } from '../../src/shared/defaults.ts'
import { savedDraft } from '../../src/shared/jobs.ts'
import { frames } from '../../src/client/api.ts'
import type { Dict, Draft, Library, Protocol } from '../../src/shared/types.ts'

// No personal account, managed provider or DSH installation is needed here.
async function host() {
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
    get: () => undefined,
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
