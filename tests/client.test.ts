import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'
import type { Draft, Library, Params } from '../src/shared/types.ts'
import { buildRequest } from '../src/protocols/request.ts'
import { resolveTarget } from '../src/client/state.ts'

test('loading a default only transfers focus from the untouched endpoint or an unfocused panel', async () => {
  const { canFocusDefault } = await import('../src/client/state.ts')
  const url = new EventTarget()
  const other = new EventTarget()
  assert.equal(canFocusDefault(false, url, url, false), true)
  assert.equal(canFocusDefault(false, null, url, false), true)
  assert.equal(canFocusDefault(true, url, url, false), false)
  assert.equal(canFocusDefault(true, null, url, false), false)
  assert.equal(canFocusDefault(false, other, url, false), false)
  assert.equal(canFocusDefault(false, null, url, true), false)
})

test('Ctrl or Meta Enter sends in the panel and stays inactive in fullscreen dialogs or IME composition', async () => {
  const { sendShortcut } = await import('../src/client/state.ts')
  const event = {
    key: 'Enter',
    ctrlKey: true,
    metaKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
  }
  assert.equal(sendShortcut(event, false), true)
  assert.equal(sendShortcut({ ...event, ctrlKey: false, metaKey: true }, false), true)
  assert.equal(sendShortcut(event, true), false)
  for (const patch of [
    { ctrlKey: false },
    { repeat: true },
    { isComposing: true },
    { defaultPrevented: true },
    { key: 'A' },
  ]) {
    assert.equal(sendShortcut({ ...event, ...patch }, false), false)
  }
})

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

function batchTarget(protocol: Draft['protocol'], params: Params): Library {
  return {
    revision: 1,
    connections: [
      { id: 'c', name: 'API', url: 'https://api.test', protocol, headers: {}, timeout: 120, hasKey: false },
    ],
    models: [{ id: 'm', name: 'Saved', model: 'demo', connectionId: 'c', params }],
    templates: [],
  }
}

test('shared limits and temperature win over saved overrides without editing the saved models', () => {
  const current = defaults()
  current.params = { stream: true, temperature: 0, temperatureExplicit: true, maxTokens: 64 }
  for (const [protocol, field] of [
    ['chat', 'max_tokens'],
    ['responses', 'max_output_tokens'],
    ['messages', 'max_tokens'],
    ['dashscope', 'max_tokens'],
  ] as const) {
    const patch = { [field]: 4096, temperature: 0.9, top_p: 0.4 }
    const lib = batchTarget(protocol, {
      stream: false,
      temperature: 0.8,
      maxTokens: 512,
      extra: protocol === 'dashscope' ? { parameters: patch } : patch,
    })
    const original = structuredClone(lib)
    const draft = resolveTarget('m', current, lib, [], true)
    const { body } = buildRequest(draft)
    const params = protocol === 'dashscope' ? body.parameters : body
    assert.equal(params[field], 64, protocol)
    assert.equal(params.temperature, 0)
    assert.equal(params.top_p, 0.4)
    assert.equal(draft.params.stream, false)
    assert.deepEqual(lib, original)
    const unshared = buildRequest(resolveTarget('m', current, lib, [])).body
    assert.equal((unshared.parameters ?? unshared)[field], 4096)
  }
})

test('shared limits honor custom target fields and only clean parameter containers', () => {
  const current = defaults()
  current.params.maxTokens = 64
  const lib = batchTarget('chat', {
    stream: true,
    maxField: ' custom_length ',
    extra: {
      max_completion_tokens: 512,
      custom_length: 4096,
      extra_body: { parameters: { temperature: 0.9, custom_length: 1024, max_output_tokens: 512, seed: 1 } },
      metadata: { temperature: 'label', max_tokens: 'label' },
    },
  })
  const original = structuredClone(lib)
  const { body } = buildRequest(resolveTarget('m', current, lib, [], true))
  assert.equal(body.custom_length, 64)
  assert.ok(!('max_completion_tokens' in body))
  assert.deepEqual(body.extra_body, { parameters: { seed: 1 } })
  assert.deepEqual(body.metadata, { temperature: 'label', max_tokens: 'label' })
  assert.deepEqual(lib, original)
})

test('sharing without a limit keeps each saved cap, including nested and custom caps', () => {
  const current = defaults()
  current.params.temperature = 0.2
  const saved = batchTarget('chat', { stream: true, maxTokens: 16 })
  assert.equal(buildRequest(resolveTarget('m', current, saved, [], true)).body.max_tokens, 16)
  const dash = batchTarget('dashscope', {
    stream: true,
    maxField: 'custom_limit',
    maxTokens: 128,
    extra: { parameters: { custom_limit: 24, temperature: 0.8 } },
  })
  const { body } = buildRequest(resolveTarget('m', current, dash, [], true))
  assert.equal(body.parameters.custom_limit, 24)
  assert.equal(body.parameters.temperature, 0.2)
})

test('a malformed DashScope parameter container cannot silently discard a shared limit', () => {
  const current = defaults()
  current.params.maxTokens = 64
  const lib = batchTarget('dashscope', { stream: true, extra: { parameters: null } })
  assert.throws(() => buildRequest(resolveTarget('m', current, lib, [], true)), /parameters/)
})

test('the current target also honors the shared values while its extra JSON stays unchanged', () => {
  const current = { ...defaults(), url: 'https://api.test', model: 'demo' }
  current.params = { stream: true, maxTokens: 64, temperature: 0, extra: { max_tokens: 4096, temperature: 1 } }
  const lib = batchTarget('chat', { stream: true })
  const { body } = buildRequest(resolveTarget('current', current, lib, [], true))
  assert.equal(body.max_tokens, 64)
  assert.equal(body.temperature, 0)
  assert.deepEqual(current.params.extra, { max_tokens: 4096, temperature: 1 })
})

test('confirmation shows the final endpoint, protocol defaults and merged fields without prompt or image data', async () => {
  const { requestSummary } = await import('../src/client/state.ts')
  const { makeProbe } = await import('../src/discovery/probes.ts')
  const d = makeProbe({ ...defaults(), url: 'https://api.test?region=private', model: 'demo' }, 'vision')
  d.user = 'private question'
  d.system = 'private guidance'
  d.key = 'private-key'
  d.headers = { 'X-Token': 'private-header' }
  d.params.extra = {
    metadata: {
      apiKey: 'private-key',
      session: 'private-session',
      nested: ['private-header'],
      image: d.images[0].data,
    },
  }
  for (const [protocol, path] of [
    ['chat', '/v1/chat/completions'],
    ['messages', '/v1/messages'],
    ['responses', '/v1/responses'],
    ['dashscope', '/api/v1/services/aigc/multimodal-generation/generation'],
  ] as const) {
    const summary = requestSummary({ ...d, protocol })
    assert.equal(summary.address, `https://api.test${path}?region=REDACTED`)
    assert.equal(summary.params.model, 'demo')
    assert.doesNotMatch(JSON.stringify(summary), /private|data:image|iVBORw0KGgo|X-Token/)
    if (protocol === 'messages') assert.equal(summary.params.max_tokens, 1024)
    if (protocol === 'responses') assert.equal(summary.params.store, false)
    if (protocol === 'dashscope') assert.equal(summary.params.parameters.incremental_output, true)
  }
  const merged = requestSummary({ ...d, params: { stream: true, temperature: 0, extra: { temperature: 0.8 } } })
  assert.equal(merged.params.temperature, 0.8)
})

test('confirmation omits unsupported default temperature and only shows forwarded managed parameters', async () => {
  const { requestSummary } = await import('../src/client/state.ts')
  const d = { ...defaults(), url: 'https://api.test', model: 'o3', user: 'private question' }
  assert.ok(!('temperature' in requestSummary(d).params))
  const managed = requestSummary({
    ...d,
    provider: 'route',
    params: { ...d.params, effort: 'high', maxTokens: 21, extra: { debug: 'private' } },
  })
  assert.equal(managed.address, 'DSH · route')
  assert.deepEqual(managed.params, { model: 'o3', reasoningEffort: 'high', maxTokens: 21 })
})

test('confirmation strips repeated credentials and copied prompt values from custom parameters and paths', async () => {
  const { requestSummary } = await import('../src/client/state.ts')
  const d = {
    ...defaults(),
    model: 'demo',
    url: 'https://api.test/private-key/v1',
    key: 'private-key',
    headers: { 'X-Token': 'pvt' },
    user: 'private question',
    system: 'private instruction',
  }
  d.params.extra = { metadata: { copy: [d.user, d.system, d.headers['X-Token']], safe: 'ok' } }
  const summary = requestSummary(d)
  assert.doesNotMatch(JSON.stringify(summary), /private|pvt/)
  assert.equal(summary.params.metadata.safe, 'ok')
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

test('streaming usage defaults apply to re-enabled streams and unconfigured saved targets without mutating them', async () => {
  const { toggleStream, requestSummary, edit } = await import('../src/client/state.ts')
  const lib = batchTarget('chat', { stream: true })
  const saved = resolveTarget('m', defaults(), lib, [])
  assert.deepEqual(requestSummary(saved).params.stream_options, { include_usage: true })
  assert.deepEqual(lib.models[0].params, { stream: true })
  const off = toggleStream(saved.params, false)
  assert.equal(buildRequest({ ...saved, params: off }).body.stream_options, undefined)
  assert.deepEqual(buildRequest({ ...saved, params: toggleStream(off, true) }).body.stream_options, {
    include_usage: true,
  })
  assert.equal(buildRequest(edit(saved, { protocol: 'messages' })).body.stream_options, undefined)
  const disabled = resolveTarget(
    'm',
    defaults(),
    batchTarget('chat', { stream: true, includeUsage: false }),
    [],
  )
  assert.deepEqual(requestSummary(disabled).params.stream_options, { include_usage: false })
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
