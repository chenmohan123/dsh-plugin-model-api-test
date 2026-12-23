import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { defaults } from '../../src/shared/defaults.ts'
import { reasoningView, streamProgress, type StreamView } from '../../src/client/reasoning.ts'

test('direct requests are independent and never follow redirects, retry or echo credentials', async (t) => {
  const { run } = await import('../../src/host/run.ts')
  const calls: any[] = []
  const server = createServer(async (req, res) => {
    let data = ''
    for await (const part of req) data += part
    const body = JSON.parse(data)
    calls.push({ body, auth: req.headers.authorization, url: req.url })
    if (body.model === 'redirect') {
      res.writeHead(307, { location: '/else' })
      res.end()
      return
    }
    if (body.model === 'error') {
      res.writeHead(401)
      res.end(JSON.stringify({ error: { message: 'fake-secret invalid' } }))
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'x-request-id': 'test-id',
      'set-cookie': 'private=value',
    })
    res.write('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n')
    res.end(
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":8,"completion_tokens":2,"total_tokens":10}}\n\ndata: [DONE]\n\n',
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = `http://127.0.0.1:${(server.address() as any).port}/v1`
  const draft = { ...defaults(), url, model: 'a' }
  const signal = AbortSignal.timeout(3000)
  const pieces: any[] = []
  const result = await run({}, draft, signal, (e) => pieces.push(e))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].auth, undefined)
  assert.equal(calls[0].url, '/v1/chat/completions')
  assert.equal(calls[0].body.temperature, 0)
  assert.deepEqual(calls[0].body.stream_options, { include_usage: true })
  assert.deepEqual(result.request?.body.stream_options, { include_usage: true })
  assert.equal(result.text, 'OK')
  assert.equal(result.status, 'success')
  assert.equal(result.requestId, 'test-id')
  assert.equal(result.usage.total, 10)
  assert.ok(pieces.some((p) => p.type === 'text' && p.value === 'OK'))
  assert.doesNotMatch(JSON.stringify(result), /private=value/)
  const failed = await run({}, { ...draft, model: 'error', user: 'new', key: 'fake-secret' }, signal, () => {})
  assert.equal(failed.http, 401)
  assert.equal(failed.status, 'failed')
  assert.equal(calls[1].auth, 'Bearer fake-secret')
  assert.deepEqual(calls[1].body.messages, [{ role: 'user', content: 'new' }])
  assert.doesNotMatch(JSON.stringify(failed), /fake-secret/)
  const redir = await run({}, { ...draft, model: 'redirect' }, signal, () => {})
  assert.equal(redir.http, 307)
  assert.equal(calls.length, 3)
})

test('streamed reasoning opens before visible text and folds before the usage trailer; JSON stays folded', async (t) => {
  const { run } = await import('../../src/host/run.ts')
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/plain/')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'OK', reasoning_content: 'summary' }, finish_reason: 'stop' }],
        }),
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const delta of [
      { reasoning_content: 'sum' },
      { content: '  ' },
      { reasoning_content: 'mary' },
      { content: 'OK' },
    ]) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`)
    }
    res.end(
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"total_tokens":11}}\n\ndata: [DONE]\n\n',
    )
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const draft = { ...defaults(), url: `http://127.0.0.1:${address.port}/v1`, model: 'example' }
  const states: (boolean | undefined)[] = []
  let view: StreamView = { text: '', reasoning: '', events: '' }
  const result = await run({}, draft, AbortSignal.timeout(3000), (piece) => {
    view = streamProgress(view, piece, Date.now())
    if (piece.type !== 'raw') states.push(reasoningView(view, Date.now())?.expanded)
  })
  assert.deepEqual(states, [true, true, true, false])
  const final = reasoningView({ ...view, outcome: result }, Date.now())
  assert.equal(result.usage.total, 11)
  assert.equal(final?.content, 'summary')
  assert.equal(final?.expanded, false)
  assert.ok(result.answer !== undefined && result.first !== undefined)
  assert.equal(final?.elapsed, result.answer - result.first)
  const single = await run(
    {},
    { ...draft, url: `http://127.0.0.1:${address.port}/plain`, params: { stream: false } },
    AbortSignal.timeout(3000),
    () => {},
  )
  const summary = reasoningView({ text: '', reasoning: '', events: '', outcome: single }, Date.now())
  assert.equal(summary?.content, 'summary')
  assert.equal(summary?.expanded, false)
  assert.equal(summary?.elapsed, undefined)
})

test('DSH one-shot call has no session, merges disjoint cache counts and reports model failure', async () => {
  const { run } = await import('../../src/host/run.ts')
  const ctx = {
    llm: {
      async *stream(options: any) {
        assert.equal(options.sessionId, undefined)
        assert.equal(options.messages.length, 1)
        if (options.model === 'bad') {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'no model' } } }
          return
        }
        yield { type: 'reasoning-delta', text: 'a' }
        yield { type: 'text-delta', text: 'done' }
        yield {
          type: 'usage',
          usage: { inputTokens: 3, cacheReadTokens: 4, cacheWriteTokens: 1, outputTokens: 5 },
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const d = { ...defaults(), provider: 'routing', model: 'a' }
  let view: StreamView = { text: '', reasoning: '', events: '' }
  const phases: string[] = []
  const r = await run(ctx, d, AbortSignal.timeout(2000), (piece) => {
    view = streamProgress(view, piece, Date.now())
    phases.push(reasoningView(view, Date.now())?.phase ?? 'none')
  })
  assert.deepEqual(phases, ['thinking', 'complete'])
  assert.equal(r.text, 'done')
  assert.equal(r.reasoning, 'a')
  assert.equal(r.usage.input, 8)
  assert.equal(r.usage.total, 13)
  assert.equal((await run(ctx, { ...d, model: 'bad' }, AbortSignal.timeout(2000), () => {})).status, 'failed')
})

test('DSH retains reported usage when a later event aborts, times out or fails', async () => {
  const { run } = await import('../../src/host/run.ts')
  for (const mode of ['cancel', 'timeout', 'error'] as const) {
    const controller = new AbortController()
    let closed = false
    const ctx = {
      llm: {
        async *stream() {
          try {
            yield { type: 'text-delta', text: 'partial' }
            yield {
              type: 'usage',
              usage: {
                inputTokens: 10,
                cacheReadTokens: 4,
                cacheWriteTokens: 1,
                outputTokens: 5,
                reasoningTokens: 2,
              },
            }
            if (mode === 'error') throw new Error('fake-private-key upstream disconnected')
            controller.abort(mode === 'timeout' ? new DOMException('deadline', 'TimeoutError') : undefined)
            yield { type: 'text-delta', text: 'must not appear' }
          } finally {
            closed = true
          }
        },
      },
    }
    const result = await run(
      ctx,
      { ...defaults(), provider: 'demo', model: 'demo', key: 'fake-private-key' },
      controller.signal,
      () => {},
    )
    assert.equal(
      result.status,
      mode === 'cancel' ? 'cancelled' : mode === 'timeout' ? 'timeout' : 'interrupted',
    )
    assert.deepEqual(result.usage, { input: 15, output: 5, cached: 4, cacheWrite: 1, reasoning: 2, total: 20 })
    assert.equal(result.text, 'partial')
    assert.equal(result.streamed, true)
    assert.ok(result.answer !== undefined)
    assert.equal(closed, true)
    assert.doesNotMatch(JSON.stringify(result), /fake-private-key|must not appear/)
  }
})

test('owner routes validate input, publish ordered events and cleanly unload', async () => {
  const { apply } = await import('../../src/host/index.ts')
  const routes = new Map(),
    cleanups: Function[] = []
  const ctx = {
    connection: { fetch: { register: (r: any) => routes.set(r.path, r) } },
    storageDomain: {
      open: async (spec: any) => ({ global: { get: () => spec.global.initial }, close: async () => {} }),
    },
    credentials: {},
    effect: (f: Function) => cleanups.push(f()),
    get: (key: string) => ctx[key as keyof typeof ctx],
    modelController: {
      catalog: async () => ({
        groups: [{ id: 'sample', name: 'sample', models: [{ id: 'the-model', name: 'Test' }] }],
      }),
    },
    llm: {
      async *stream() {
        yield { type: 'text-delta', text: 'OK' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  await apply(ctx)
  const call = async (path: string, body: any) => {
    const r = routes.get('/api/model-api-test/' + path)
    assert.ok(r)
    return r.fetch(
      new Request('http://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  }
  assert.equal((await call('run', {})).status, 400)
  const preview = await call('preview', {
    draft: { ...defaults(), model: 'demo', url: 'https://example.test' },
  })
  assert.equal(preview.status, 200)
  assert.deepEqual((await preview.json()).body.stream_options, { include_usage: true })
  const result = await call('run', {
    id: 'a',
    draft: { ...defaults(), provider: 'sample', model: 'the-model' },
  })
  const frames = (await result.text())
    .trim()
    .split('\n')
    .map((s: string) => JSON.parse(s))
  assert.equal(frames[0].piece.value, 'OK')
  assert.equal(frames.at(-1).outcome.status, 'success')
  assert.equal(frames.at(-1).id, 'a')
  assert.equal(frames.at(-1).seq, 2)
  for (const cleanup of cleanups) await cleanup?.()
})

test('a short local key and innocuous query values cannot corrupt the outcome status, text or model ID', async (t) => {
  const { run } = await import('../../src/host/run.ts')
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id: 'request-id',
        model: 'small-v1',
        choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }],
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const r = await run(
    {},
    {
      ...defaults(),
      url: `http://127.0.0.1:${(server.address() as any).port}/v1?project=1`,
      key: 's',
      model: 'small-v1',
      headers: { 'X-Mode': 'O' },
    },
    AbortSignal.timeout(3000),
    () => {},
  )
  assert.equal(r.status, 'success')
  assert.equal(r.model, 'small-v1')
  assert.equal(r.text, 'OK')
})

test('timeout aborts a stalled upstream, preserves received text and never retries', async (t) => {
  const { run } = await import('../../src/host/run.ts')
  let count = 0
  const server = createServer((_req, res) => {
    count++
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const ctrl = new AbortController()
  const outcome = await run(
    {},
    { ...defaults(), model: 'local', url: `http://127.0.0.1:${(server.address() as any).port}` },
    AbortSignal.any([ctrl.signal, AbortSignal.timeout(5000)]),
    (p) => {
      if (p.type === 'text') ctrl.abort(new DOMException('deadline', 'TimeoutError'))
    },
  )
  assert.equal(outcome.text, 'first')
  assert.equal(outcome.status, 'timeout')
  assert.equal(count, 1)
})
