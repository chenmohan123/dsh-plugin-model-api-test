import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'
import { buildRequest } from '../src/protocols/request.ts'
import { decodeResponse } from '../src/protocols/response.ts'
import { judgeProbe } from '../src/discovery/probes.ts'
import { run } from '../src/host/run.ts'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { Draft } from '../src/shared/types.ts'

const base: Draft = { ...defaults(), model: 'o3', url: 'https://example.test' }
test('omit only the default temperature for known incompatible routes', () => {
  for (const draft of [
    base,
    { ...base, protocol: 'responses' as const },
    { ...base, protocol: 'messages' as const, model: 'claude-opus-4-7' },
    {
      ...base,
      protocol: 'messages' as const,
      model: 'claude-test',
      params: { ...base.params, budget: 1024, maxTokens: 2048 },
    },
  ]) {
    assert.equal(buildRequest(draft).body.temperature, undefined)
    assert.equal(
      buildRequest({ ...draft, params: { ...draft.params, temperatureExplicit: true } }).body.temperature,
      0,
    )
  }
  assert.equal(buildRequest({ ...base, model: 'demo' }).body.temperature, 0)
  assert.equal(buildRequest({ ...base, params: { stream: true, temperature: 0.5 } }).body.temperature, 0.5)
})

test('DashScope routes distinct Qwen snapshots and respects discovered input modalities', () => {
  const d: Draft = { ...base, protocol: 'dashscope', model: 'qwen3.7-max' }
  assert.match(buildRequest(d).url, /text-generation/)
  assert.match(buildRequest({ ...d, model: 'qwen3.7-max-2026-05-20' }).url, /text-generation/)
  assert.match(buildRequest({ ...d, model: 'qwen3.7-max-2026-06-08' }).url, /multimodal-generation/)
  assert.match(buildRequest({ ...d, model: 'other', visionHint: true }).url, /multimodal-generation/)
  assert.match(buildRequest({ ...d, dashMode: 'text', visionHint: true }).url, /text-generation/)
})

test('a generic DONE does not complete an interrupted typed event stream', async () => {
  for (const [protocol, event] of [
    ['messages', { type: 'content_block_delta', delta: { type: 'text_delta', text: 'OK' } }],
    ['responses', { type: 'response.output_text.delta', delta: 'OK' }],
  ] as const) {
    const r = await decodeResponse(
      new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      }),
      protocol,
      () => {},
    )
    assert.equal(r.status, 'interrupted')
    assert.equal(r.text, 'OK')
    assert.equal(judgeProbe('connect', r), 'unknown')
  }
})

test('an unsupported media format, effort value or streaming combination is inconclusive', () => {
  for (const [probe, error] of [
    ['vision', 'Unsupported image format; try JPEG'],
    ['tools', 'This model supports tools, but does not support streaming'],
    ['thinking', 'Unsupported value for reasoning_effort: medium. Supported: low and high.'],
  ] as const) {
    assert.equal(judgeProbe(probe, { status: 'failed', text: '', reasoning: '', usage: {}, error }), 'unknown')
  }
})

test('DashScope raw qwen-plus defaults to cumulative streaming without repeating output', async (t) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: {"output":{"text":"O"}}\n\ndata: {"output":{"text":"OK","finish_reason":"stop"}}\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  const raw = JSON.stringify({ model: 'qwen-plus', input: { messages: [{ role: 'user', content: 'hi' }] } })
  const r = await run(
    {},
    { ...base, url, raw, protocol: 'dashscope', model: 'qwen-plus' },
    AbortSignal.timeout(5000),
    () => {},
  )
  assert.equal(r.text, 'OK')
})
