import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'

test('changing endpoint invalidates inherited credentials but model change keeps connection', async () => {
  const { edit } = await import('../src/client/state.ts')
  const d = {
    ...defaults(),
    url: 'https://old.test',
    modelId: 'm',
    connectionId: 'c',
    stored: true,
    key: 'private',
    headers: { 'x-header': 'private' },
  }
  const moved = edit(d, { url: 'https://new.test' })
  assert.equal(moved.key, '')
  assert.equal(moved.stored, false)
  assert.deepEqual(moved.headers, {})
  assert.equal(edit(d, { model: 'other' }).stored, true)
  assert.equal(edit(d, { model: 'other' }).modelId, undefined)
})

test('UI reads split UTF-8 and rejects incomplete or misrouted responses', async () => {
  const { frames } = await import('../src/client/api.ts')
  const data = new TextEncoder().encode(
    '{"id":"a","seq":1,"piece":{"type":"text","value":"测"}}\n{"id":"a","seq":2,"outcome":{"text":"测","status":"success"}}\n',
  )
  const resp = new Response(
    new ReadableStream({
      start(c) {
        for (const byte of data) c.enqueue(new Uint8Array([byte]))
        c.close()
      },
    }),
  )
  const parts: string[] = []
  assert.equal((await frames(resp, 'a', (p) => parts.push(p.value))).status, 'success')
  assert.deepEqual(parts, ['测'])
  await assert.rejects(frames(new Response(data), 'wrong', () => {}))
  await assert.rejects(frames(new Response(''), 'a', () => {}))
})

test('batch target validation catches zero and excessive runs before network calls', async () => {
  const { validateBatch } = await import('../src/client/state.ts')
  assert.throws(() => validateBatch(1, 0, 1, 0))
  assert.throws(() => validateBatch(3, 34, 2, 0))
  assert.throws(() => validateBatch(1, 3, 6, 0))
  assert.doesNotThrow(() => validateBatch(2, 50, 4, 200))
})

test('preview flags only overwritten form values including nested DashScope parameters', async () => {
  const { overrides } = await import('../src/client/state.ts')
  const d = { ...defaults(), protocol: 'dashscope' as const, model: 'demo', url: 'https://api.example.test' }
  d.params.extra = { parameters: { temperature: 0.9, top_p: 0.9, incremental_output: false } }
  assert.deepEqual(overrides(d), ['parameters.temperature', 'parameters.incremental_output'])
  assert.deepEqual(overrides({ ...d, raw: '{}' }), [])
})

test('clear and target changes guard hand-edited raw input, but ordinary form keys remain usable', async () => {
  const { rawChanged } = await import('../src/client/state.ts')
  const { buildRequest } = await import('../src/protocols/request.ts')
  const d = { ...defaults(), url: 'https://example.test', model: 'demo' }
  assert.equal(rawChanged(d), false)
  assert.equal(rawChanged({ ...d, raw: JSON.stringify(buildRequest(d).body, null, 2) }), false)
  assert.equal(rawChanged({ ...d, raw: '{' }), true)
})

test('turning off streaming omits stream-only settings and keeps sampling values', async () => {
  const { toggleStream } = await import('../src/client/state.ts')
  assert.deepEqual(toggleStream({ temperature: 0, stream: true, includeUsage: true }, false), {
    temperature: 0,
    stream: false,
  })
  assert.equal(toggleStream({ stream: false }, true).stream, true)
})

test('saving without opt-in drops duplicated key material even in nonstandard headers', async () => {
  const { configDraft } = await import('../src/client/state.ts')
  const d = {
    ...defaults(),
    key: 'sample-private-key',
    user: 'private-question',
    headers: { custom: 'sample-private-key', Authorization: 'Bearer demo', trace: 'public' },
  }
  const saved = configDraft(d, false)
  assert.equal(saved.key, '')
  assert.equal(saved.user, '')
  assert.deepEqual(saved.headers, { trace: 'public' })
  assert.equal(configDraft(d, true).headers.custom, 'sample-private-key')
})
