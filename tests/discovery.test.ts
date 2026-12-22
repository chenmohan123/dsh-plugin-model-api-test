import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { crc32, inflateSync } from 'node:zlib'
import { discover, judgeProbe, makeProbe } from '../src/discovery/index.ts'
import { modelInfo } from '../src/discovery/metadata.ts'
import type { Decoded, Draft, Probe } from '../src/shared/types.ts'

function draft(patch: Partial<Draft> = {}): Draft {
  return {
    protocol: 'chat',
    url: 'https://unused.invalid',
    headers: {},
    timeout: 5,
    model: 'sample',
    key: '',
    user: '',
    system: '',
    userMode: 'text',
    systemMode: 'text',
    params: { stream: true },
    images: [],
    ...patch,
  }
}

async function local(t: TestContext, reply: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(reply).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  return `http://127.0.0.1:${addr.port}`
}

const fresh = () => new AbortController().signal

test('OpenAI metadata uses only the supplied list URL and headers, preserving unknown capabilities', async (t) => {
  const requests: IncomingMessage[] = []
  const base = await local(t, (req, res) => {
    requests.push(req)
    res.end(
      JSON.stringify({
        object: 'list',
        data: [
          { object: 'model', id: 'basic-vl', created: 1234, owned_by: 'company' },
          {
            id: 'extended',
            name: 'Extended',
            context_length: 131072,
            max_input_tokens: 65536,
            top_provider: { max_completion_tokens: 8192 },
            architecture: { input_modalities: ['text', 'image'] },
            supported_parameters: ['tools', 'structured_outputs', 'reasoning'],
            reasoning_efforts: ['low', 'high'],
            pricing: { prompt: '0.001', completion: '0.012', unit: 'USD/token' },
          },
          { id: 'basic-vl' },
          null,
          { id: '' },
          { id: 5 },
        ],
      }),
    )
  })
  const url = base + '/gateway/v1/models?region=one'
  const entries = await discover(
    draft({ key: 'unused', headers: { 'x-private': 'unused' } }),
    url,
    { 'x-operation': 'models' },
    fresh(),
    false,
  )
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'GET')
  assert.equal(requests[0].url, '/gateway/v1/models?region=one')
  assert.equal(requests[0].headers['x-operation'], 'models')
  assert.equal(requests[0].headers.authorization, undefined)
  assert.equal(requests[0].headers['x-private'], undefined)
  assert.deepEqual(
    entries.map((m) => m.id),
    ['basic-vl', 'extended'],
  )
  const [basic, info] = entries
  assert.equal(basic.provider, 'company')
  assert.equal(basic.source, 'api')
  assert.equal(basic.vision, undefined)
  assert.equal(basic.tools, undefined)
  assert.equal(basic.context, undefined)
  assert.equal(info.context, 131072)
  assert.equal(info.maxInput, 65536)
  assert.equal(info.maxOutput, 8192)
  assert.equal(info.vision, true)
  assert.equal(info.structured, true)
  assert.equal(info.thinking, true)
  assert.equal(info.tools, true)
  assert.deepEqual(info.efforts, ['low', 'high'])
  assert.match(info.price!, /0\.001.*0\.012.*USD\/token/)
})

test('OpenAI detail encodes the model as one segment without changing query or origin', async (t) => {
  const paths: string[] = []
  const model = 'vendor/mini?x=1#v'
  const base = await local(t, (req, res) => {
    paths.push(req.url!)
    res.end(JSON.stringify({ id: model, object: 'model', owned_by: 'vendor' }))
  })
  const url = base + '/v1/models/?region=two'
  const [info] = await discover(draft({ protocol: 'responses', model }), url, {}, fresh(), true)
  assert.equal(info.id, model)
  for (const invalid of ['', '..', '.']) {
    await assert.rejects(discover(draft({ model: invalid }), url, {}, fresh(), true))
  }
  assert.deepEqual(paths, ['/v1/models/vendor%2Fmini%3Fx%3D1%23v?region=two'])
})

test('a missing detail falls back to the configured catalog, matches the exact ID and stops on its page', async (t) => {
  const seen: string[] = []
  const base = await local(t, (req, res) => {
    seen.push(`${req.method} ${req.url} ${req.headers['x-tenant']}`)
    if (seen.length === 1) return res.writeHead(404).end('not a public error message')
    if (seen.length === 2)
      return res.end(
        JSON.stringify({
          data: [{ id: 'vendor/Mini', name: 'vendor/mini' }, { id: 'vendor/mini-v2' }],
          has_more: true,
          last_id: 'x&y',
        }),
      )
    if (seen.length === 3)
      return res.end(
        JSON.stringify({
          id: 'page-id',
          data: [{ id: 'vendor/mini', max_model_len: 262144, supports_vision: false }],
          has_more: true,
          last_id: 'unused',
        }),
      )
    res.writeHead(500).end()
  })
  const list = await discover(
    draft({ model: ' vendor/mini ' }),
    base + '/gateway/models/?region=one',
    { 'x-tenant': 'blue' },
    fresh(),
    true,
  )
  assert.deepEqual(seen, [
    'GET /gateway/models/vendor%2Fmini?region=one blue',
    'GET /gateway/models/?region=one blue',
    'GET /gateway/models/?region=one&after=x%26y blue',
  ])
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'vendor/mini')
  assert.equal(list[0].source, 'catalog')
  assert.equal(list[0].context, 262144)
  assert.equal(list[0].vision, false)
})

test('405 uses the protocol-specific list form for Responses, Messages and DashScope', async (t) => {
  const paths: string[] = []
  const base = await local(t, (req, res) => {
    paths.push(req.url!)
    const url = new URL(req.url!, 'http://localhost')
    if (url.pathname.endsWith('/sample') || url.searchParams.has('model')) return res.writeHead(405).end()
    if (url.pathname === '/dash')
      return res.end(JSON.stringify({ output: { models: [{ model: 'sample' }], total: 1 } }))
    if (url.pathname === '/messages' && !url.searchParams.has('after_id'))
      return res.end(JSON.stringify({ data: [{ id: 'other' }], has_more: true, last_id: 'other' }))
    res.end(JSON.stringify({ data: [{ id: 'sample' }] }))
  })
  for (const protocol of ['responses', 'messages', 'dashscope'] as const) {
    const url = base + (protocol === 'dashscope' ? '/dash?page_size=4' : '/' + protocol)
    const list = await discover(draft({ protocol }), url, {}, fresh(), true)
    assert.deepEqual(
      list.map((m) => [m.id, m.source]),
      [['sample', 'catalog']],
    )
  }
  assert.deepEqual(paths, [
    '/responses/sample',
    '/responses',
    '/messages/sample',
    '/messages',
    '/messages?after_id=other',
    '/dash?page_size=4&model=sample&page_no=1',
    '/dash?page_size=4&page_no=1',
  ])
})

test('unsupported metadata or an unmatched list is empty only for detail, not an error on the inference target', async (t) => {
  const paths: string[] = []
  const base = await local(t, (req, res) => {
    paths.push(req.url!)
    if (req.url === '/other')
      return res.end(JSON.stringify({ data: [{ id: 'SAMPLE', name: 'sample' }, { id: 'sample:latest' }] }))
    res.writeHead(req.url === '/missing' ? 405 : 404).end('private')
  })
  for (const path of ['/other', '/missing'])
    assert.deepEqual(await discover(draft(), base + path, {}, fresh(), true), [])
  await assert.rejects(discover(draft(), base + '/missing', {}, fresh(), false), /HTTP 405/)
  assert.deepEqual(paths, ['/other/sample', '/other', '/missing/sample', '/missing', '/missing'])
})

test('authentication, permission, rate limits, redirects and server errors never become missing metadata', async (t) => {
  let count = 0
  const base = await local(t, (req, res) => {
    count++
    const [, stage, code] = req.url!.split('/')
    const status = stage === 'fallback' && req.url!.endsWith('/sample') ? 404 : Number(code)
    res.writeHead(status, { location: '/should-not-follow' }).end('private response text')
  })
  for (const stage of ['detail', 'fallback'])
    for (const status of [401, 403, 429, 302, 500, 503]) {
      const before = count
      await assert.rejects(
        discover(draft(), `${base}/${stage}/${status}`, {}, fresh(), true),
        (err: Error) => err.message.includes(`HTTP ${status}`) && !err.message.includes('private'),
      )
      assert.equal(count - before, stage === 'detail' ? 1 : 2)
    }
})

test('fallback preserves cancellation, cursor checks, malformed responses and the entry budget', async (t) => {
  const ctrl = new AbortController()
  const base = await local(t, (req, res) => {
    if (req.url!.endsWith('/sample')) return res.writeHead(404).end()
    if (req.url === '/cancel') {
      ctrl.abort()
      return res.end()
    }
    if (req.url === '/size') return res.end(JSON.stringify({ data: Array(10001).fill({ id: 'sample' }) }))
    if (req.url === '/invalid') return res.end('private invalid body')
    if (req.url === '/later?after=cursor') return res.writeHead(404).end()
    res.end(JSON.stringify({ data: [{ id: 'other' }], has_more: true, last_id: 'cursor' }))
  })
  const lookup = (path: string, signal = fresh()) => discover(draft(), base + path, {}, signal, true)
  await assert.rejects(lookup('/cancel', ctrl.signal), { name: 'AbortError' })
  await assert.rejects(lookup('/size'), /entry limit/)
  await assert.rejects(lookup('/invalid'), /Invalid JSON/)
  await assert.rejects(lookup('/loop'), /Repeated model catalog page cursor/)
  await assert.rejects(lookup('/later'), /HTTP 404/)
})

test('local inference limits may be split across the root and model_info, independently of position embeddings', () => {
  const info = modelInfo({
    id: 'local',
    max_model_len: 32768,
    max_input_tokens: 30000,
    model_info: { max_output_tokens: 2048, max_position_embeddings: 131072 },
  })!
  assert.equal(info.context, 32768)
  assert.equal(info.maxInput, 30000)
  assert.equal(info.maxOutput, 2048)
  assert.equal(info.maxPositionEmbeddings, 131072)
  assert.equal(modelInfo({ id: 'x', model_info: { max_context_length: 65536 } })?.context, 65536)
  assert.equal(modelInfo({ id: 'x', context_length: 16384, model_info: { context_window: 0 } })?.context, 16384)
  assert.equal(modelInfo({ id: 'x', context_length: 131072, max_model_len: 8192 })?.context, 8192)
  assert.equal(modelInfo({ id: 'x', max_context_length: 4096 })?.context, 4096)
  const architecture = modelInfo({ id: 'named-128k', max_position_embeddings: 131072 })!
  assert.equal(architecture.maxPositionEmbeddings, 131072)
  assert.equal(architecture.context, undefined)
  for (const invalid of [0, -2, 1.25, Number.MAX_SAFE_INTEGER + 1, '128K', null, true, {}]) {
    const row = modelInfo({
      id: 'x',
      max_model_len: invalid,
      max_context_length: invalid,
      max_position_embeddings: invalid,
    })!
    assert.equal(row.context, undefined)
    assert.equal(row.maxPositionEmbeddings, undefined)
  }
})

test('OpenAI-compatible providers may explicitly report unsupported features and a separate output ceiling', async (t) => {
  const base = await local(t, (_req, res) =>
    res.end(
      JSON.stringify({
        data: [
          {
            id: 'compat',
            context_window: 8192,
            max_completion_tokens: 2048,
            supports_vision: false,
            supports_function_calling: true,
            supports_response_schema: true,
            supports_reasoning: false,
          },
        ],
      }),
    ),
  )
  const [info] = await discover(draft(), base, {}, fresh(), false)
  assert.equal(info.vision, false)
  assert.equal(info.thinking, false)
  assert.equal(info.tools, true)
  assert.equal(info.structured, true)
  assert.equal(info.maxInput, undefined)
  assert.equal(info.maxOutput, 2048)
})

test('Anthropic follows after_id, merges duplicates and distinguishes input limit from context', async (t) => {
  const paths: string[] = []
  const entry = {
    type: 'model',
    id: 'claude-x',
    display_name: 'Claude X',
    created_at: '2026-01-01',
    max_input_tokens: 200000,
    max_tokens: 64000,
    capabilities: {
      image_input: { supported: true },
      structured_outputs: { supported: false },
      thinking: { supported: true },
      effort: {
        supported: true,
        low: { supported: true },
        medium: { supported: false },
        high: { supported: true },
      },
    },
  }
  const base = await local(t, (req, res) => {
    paths.push(req.url!)
    res.end(
      JSON.stringify(
        req.url!.endsWith('/claude-x')
          ? entry
          : paths.length === 1
            ? { data: [entry], has_more: true, first_id: 'claude-x', last_id: 'claude-x' }
            : { data: [{ id: 'claude-x' }, { id: 'claude-y' }], has_more: false, last_id: 'claude-y' },
      ),
    )
  })
  const d = draft({ protocol: 'messages', model: 'claude-x' })
  const entries = await discover(d, base + '/v1/models?limit=2', {}, fresh(), false)
  assert.deepEqual(
    entries.map((m) => m.id),
    ['claude-x', 'claude-y'],
  )
  const [info] = await discover(d, base + '/v1/models', {}, fresh(), true)
  assert.deepEqual(paths, ['/v1/models?limit=2', '/v1/models?limit=2&after_id=claude-x', '/v1/models/claude-x'])
  assert.deepEqual(entries[0], info)
  assert.equal(info.name, 'Claude X')
  assert.equal(info.context, undefined)
  assert.equal(info.maxInput, 200000)
  assert.equal(info.maxOutput, 64000)
  assert.equal(info.vision, true)
  assert.equal(info.structured, false)
  assert.equal(info.thinking, true)
  assert.deepEqual(info.efforts, ['low', 'high'])
})

test('DashScope pages by output.total, de-duplicates, preserves price units and filters exact IDs', async (t) => {
  const calls: URLSearchParams[] = []
  const entry = {
    model: 'qwen/test',
    name: '千问',
    provider: 'qwen',
    features: ['function-calling', 'structured-outputs'],
    capabilities: ['TG', 'Reasoning'],
    inference_metadata: { request_modality: ['Text', 'Image'] },
    model_info: { context_window: 131072, max_input_tokens: 130048, max_output_tokens: 16384 },
    prices: [
      {
        range_name: '0-32k',
        prices: [
          { type: 'input_token', price: '2', price_unit: '每百万tokens', price_name: '输入' },
          { type: 'output_token', price: '8', price_unit: '每百万tokens', price_name: '输出' },
        ],
      },
    ],
  }
  const base = await local(t, (req, res) => {
    const query = new URL(req.url!, 'http://localhost').searchParams
    calls.push(query)
    const page = Number(query.get('page_no'))
    const exact = query.has('model')
    const models = exact
      ? [entry, { model: 'qwen/test-2' }]
      : page === 1
        ? [entry, { model: 'text' }]
        : [{ model: 'text' }, { model: 'photo', capabilities: ['VU'], model_info: { context_window: null } }]
    res.end(
      JSON.stringify({
        success: true,
        code: null,
        message: null,
        output: {
          total: exact ? 2 : 4,
          page_no: page,
          page_size: 2,
          models,
        },
      }),
    )
  })
  const d = draft({ protocol: 'dashscope', model: 'qwen/test' })
  const url = base + '/api/v1/models?language=zh-CN&page_size=2'
  const all = await discover(d, url, {}, fresh(), false)
  assert.deepEqual(
    all.map((m) => m.id),
    ['qwen/test', 'text', 'photo'],
  )
  assert.equal(all[1].thinking, undefined)
  assert.equal(all[2].vision, true)
  assert.equal(all[2].context, undefined)
  const exact = await discover(d, url, {}, fresh(), true)
  assert.deepEqual(exact, [all[0]])
  assert.deepEqual(
    calls.map((q) => [q.get('language'), q.get('page_no'), q.get('model')]),
    [
      ['zh-CN', '1', null],
      ['zh-CN', '2', null],
      ['zh-CN', '1', 'qwen/test'],
    ],
  )
  const [info] = exact
  assert.equal(info.context, 131072)
  assert.equal(info.maxInput, 130048)
  assert.equal(info.maxOutput, 16384)
  assert.equal(info.name, '千问')
  assert.equal(info.provider, 'qwen')
  assert.equal(info.tools, true)
  assert.equal(info.thinking, true)
  assert.equal(info.structured, true)
  assert.equal(info.vision, true)
  assert.match(info.price!, /0-32k.*输入.*2.*每百万tokens.*输出.*8.*每百万tokens/)
})

test('DashScope stops at the total row count on a short last page even without page_size', async (t) => {
  let count = 0
  const base = await local(t, (_req, res) => {
    count++
    const models = count === 1 ? [{ model: 'a' }, { model: 'b' }] : [{ model: 'c' }]
    res.end(JSON.stringify({ output: { total: 3, models } }))
  })
  const entries = await discover(draft({ protocol: 'dashscope' }), base, {}, fresh(), false)
  assert.equal(count, 2)
  assert.deepEqual(
    entries.map((model) => model.id),
    ['a', 'b', 'c'],
  )
})

test('DashScope stops malformed pagination instead of requesting the same page repeatedly', async (t) => {
  let count = 0
  const base = await local(t, (_req, res) => {
    count++
    res.end(JSON.stringify({ output: { total: 4, page_no: 1, page_size: 1, models: [{ model: 'a' }] } }))
  })
  await assert.rejects(discover(draft({ protocol: 'dashscope' }), base, {}, fresh(), false), /page/i)
  assert.equal(count, 2)
})

test('404, malformed bodies and protocol errors remain distinct from an empty catalog without echoing secrets', async (t) => {
  const base = await local(t, (req, res) => {
    if (req.url === '/missing') res.writeHead(404)
    if (req.url === '/empty') return res.end('{"data":[]}')
    if (req.url === '/error') return res.end('{"error":{"message":"private"},"data":[]}')
    if (req.url?.startsWith('/dash'))
      return res.end('{"success":false,"message":"private","output":{"models":[]}}')
    res.end('private')
  })
  const d = draft({ protocol: 'messages' })
  await assert.rejects(discover(d, base + '/missing', {}, fresh(), false), /HTTP 404/)
  for (const path of ['/error', '/invalid', '/dash']) {
    const protocol = path === '/dash' ? 'dashscope' : 'chat'
    await assert.rejects(
      discover(draft({ protocol }), base + path, {}, fresh(), false),
      (error: Error) => !error.message.includes('private'),
    )
  }
  assert.deepEqual(await discover(d, base + '/empty', {}, fresh(), false), [])
})

test('discovery refuses redirects and never follows a URL supplied in the next page body', async (t) => {
  let forwarded = 0
  const other = await local(t, (_req, res) => {
    forwarded++
    res.end('{"data":[]}')
  })
  const base = await local(t, (req, res) => {
    if (req.url === '/redirect') return res.writeHead(302, { location: other }).end()
    res.end(JSON.stringify({ data: [{ id: 'one' }], next: other, has_more: false }))
  })
  const headers = { 'x-api-key': 'test-only' }
  await assert.rejects(discover(draft(), base + '/redirect', headers, fresh(), false), /302|redirect/i)
  const [model] = await discover(draft(), base + '/models', headers, fresh(), false)
  assert.equal(model.id, 'one')
  assert.equal(forwarded, 0)
})

test('repeated cursors cannot loop or override the configured base and query', async (t) => {
  const paths: string[] = []
  const base = await local(t, (req, res) => {
    paths.push(req.url!)
    res.end(JSON.stringify({ data: [{ id: 'one' }], has_more: true, last_id: 'same&tenant=B' }))
  })
  await assert.rejects(discover(draft(), base + '/models?tenant=A', {}, fresh(), false), /page|cursor/i)
  assert.deepEqual(paths, ['/models?tenant=A', '/models?tenant=A&after=same%26tenant%3DB'])
})

test('discovery bounds streamed response size without relying on Content-Length', async (t) => {
  const base = await local(t, (_req, res) => {
    res.write('{"data":[],"description":"')
    res.end('a'.repeat(8 * 1024 * 1024) + '"}')
  })
  await assert.rejects(discover(draft(), base, {}, fresh(), false), /large|limit|size/i)
})

test('cancellation stops a partial body and a pre-cancelled query makes no request', async (t) => {
  const controller = new AbortController()
  let count = 0
  const base = await local(t, (_req, res) => {
    count++
    res.write('{"data":[')
    controller.abort()
  })
  for (let i = 0; i < 2; i++) {
    await assert.rejects(discover(draft(), base, {}, controller.signal, false), { name: 'AbortError' })
  }
  assert.equal(count, 1)
})

function decoded(patch: Partial<Decoded>): Decoded {
  return { text: '', reasoning: '', usage: {}, status: 'success', ...patch }
}

const probes: Probe[] = ['connect', 'vision', 'structured', 'tools', 'thinking']

test('streaming Chat probes honour usage exclusions without copying arbitrary request fields', () => {
  for (const includeUsage of [false, 'omit'] as const) {
    const d = draft({ params: { stream: true, includeUsage, extra: { private: 'excluded' } } })
    for (const kind of probes) {
      const next = makeProbe(d, kind)
      assert.equal(next.params.includeUsage, includeUsage)
      assert.equal(next.params.extra, undefined)
    }
  }
})

test('all probes discard prompts, raw mode, photos and custom body fields while preserving the target and credentials', () => {
  const d = draft({
    user: 'private user',
    system: 'private system',
    userMode: 'json',
    systemMode: 'json',
    raw: 'private raw',
    params: {
      stream: false,
      extra: { body: 'private' },
      tools: [{ name: 'private' }],
      stop: ['private'],
      temperature: 1.9,
      schema: { description: 'private' },
    },
    headers: { 'x-client': 'sample' },
    auth: 'bearer',
    key: 'for-test',
    stored: true,
    revision: 6,
    connectionId: 'conn',
    modelId: 'my-model',
    images: [{ name: 'private', data: 'private', size: 42 }],
  })
  const snapshot = structuredClone(d)
  for (const probe of probes) {
    const next = makeProbe(d, probe)
    assert.equal(next.raw, undefined)
    assert.equal(next.userMode, 'text')
    assert.equal(next.systemMode, 'text')
    assert.equal(next.system, '')
    assert.ok(next.user.trim())
    assert.doesNotMatch(JSON.stringify(next), /private/)
    assert.equal(next.params.stream, false)
    assert.equal(next.images.length, probe === 'vision' ? 1 : 0)
    assert.equal(next.params.tools?.length ?? 0, probe === 'tools' ? 1 : 0)
    for (const key of [
      'url',
      'headers',
      'key',
      'auth',
      'model',
      'modelId',
      'stored',
      'connectionId',
      'revision',
    ] as const) {
      assert.deepEqual(next[key], snapshot[key])
    }
  }
  assert.deepEqual(d, snapshot)
})

test('connectivity requires the exact OK answer for a positive verdict, independent of transport success', () => {
  assert.match(makeProbe(draft(), 'connect').user, /\bOK\b/)
  assert.equal(judgeProbe('connect', decoded({ text: '  OK\r\n' })), 'observed')
  assert.equal(judgeProbe('connect', decoded({ text: 'OK!' })), 'unknown')
  assert.equal(judgeProbe('connect', decoded({ text: 'OK', status: 'interrupted' })), 'unknown')
})

test('vision uses a decodable red square on white without revealing the answer in its prompt', () => {
  const probe = makeProbe(draft(), 'vision')
  assert.equal(probe.images.length, 1)
  const [image] = probe.images
  assert.doesNotMatch(probe.user, /red|square|红|方形/i)
  assert.match(image.data, /^data:image\/png;base64,/)
  const png = Buffer.from(image.data.split(',')[1], 'base64')
  assert.equal(png.length, image.size)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16), 128)
  assert.equal(png.readUInt32BE(20), 128)
  const data: Buffer[] = []
  for (let pos = 8; pos < png.length; ) {
    const end = pos + 8 + png.readUInt32BE(pos)
    assert.equal(crc32(png.subarray(pos + 4, end)), png.readUInt32BE(end))
    if (png.toString('ascii', pos + 4, pos + 8) === 'IDAT') data.push(png.subarray(pos + 8, end))
    pos = end + 4
  }
  const rows = inflateSync(Buffer.concat(data))
  const stride = 128 * 3 + 1
  assert.equal(rows.length, stride * 128)
  for (let y = 0; y < 128; y++) {
    assert.equal(rows[y * stride], 0)
    for (let x = 0; x < 128; x++) {
      const inside = y >= 24 && y < 104 && x >= 24 && x < 104
      assert.equal(rows.readUIntBE(y * stride + x * 3 + 1, 3), inside ? 0xff0000 : 0xffffff)
    }
  }
  for (const text of ['Red square.', '红色正方形'])
    assert.equal(judgeProbe('vision', decoded({ text })), 'observed')
  for (const text of ['red circle', 'not a red square', 'blue square']) {
    assert.equal(judgeProbe('vision', decoded({ text })), 'unknown')
  }
})

test('structured output must match the declared object including its exact keys and types', () => {
  const { params, user } = makeProbe(draft(), 'structured')
  assert.equal(params.format, 'json_schema')
  assert.deepEqual(params.schema, {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  })
  assert.match(user, /json/i)
  assert.equal(judgeProbe('structured', decoded({ text: ' {"ok": true} ' })), 'observed')
  for (const text of ['[true]', 'null', '{"ok":false}', '{"ok":"true"}', '{"ok":true,"more":1}', 'OK']) {
    assert.equal(judgeProbe('structured', decoded({ text })), 'unknown')
  }
})

test('tools only declares one native function and verifies its name and arguments for each protocol', () => {
  for (const protocol of ['chat', 'responses', 'messages', 'dashscope'] as const) {
    const probe = makeProbe(draft({ protocol }), 'tools')
    const tool = probe.params.tools![0]
    const fn = protocol === 'chat' || protocol === 'dashscope' ? tool.function : tool
    const schema = protocol === 'messages' ? fn.input_schema : fn.parameters
    assert.equal(fn.name, 'probe_echo')
    assert.deepEqual(schema.required, ['ok'])
    assert.equal(schema.properties.ok.type, 'boolean')
    assert.equal(schema.additionalProperties, false)
    assert.match(probe.user, /probe_echo/)
  }
  const call = { name: 'probe_echo', arguments: '{"ok":true}' }
  for (const tool of [
    { type: 'function', function: call },
    { type: 'function_call', ...call },
    { type: 'tool_use', name: 'probe_echo', input: { ok: true } },
  ]) {
    assert.equal(judgeProbe('tools', decoded({ tools: [tool] })), 'observed')
  }
  for (const tool of [
    null,
    { name: 'another', input: { ok: true } },
    { function: { ...call, arguments: '{' } },
    { name: 'probe_echo', input: { ok: 1 } },
    { name: 'probe_echo', input: { ok: true, extra: 0 } },
  ]) {
    assert.equal(judgeProbe('tools', decoded({ text: 'probe_echo', tools: [tool] })), 'unknown')
  }
})

test('thinking preserves the selected effort or budget and requires reasoning evidence', () => {
  const d = draft({
    params: {
      stream: true,
      effort: 'high',
      thinkingFormat: 'deepseek',
      includeUsage: true,
      maxField: 'max_completion_tokens',
      maxTokens: 1500,
    },
  })
  const { params } = makeProbe(d, 'thinking')
  assert.equal(params.thinking, 'on')
  assert.equal(params.effort, 'high')
  assert.equal(params.thinkingFormat, 'deepseek')
  assert.equal(params.includeUsage, true)
  assert.equal(params.maxField, 'max_completion_tokens')
  assert.equal(params.maxTokens, 1500)
  assert.equal(makeProbe(d, 'connect').params.effort, undefined)
  const budget = makeProbe(
    draft({ protocol: 'messages', params: { stream: false, budget: 2048 } }),
    'thinking',
  ).params
  assert.equal(budget.budget, 2048)
  assert.ok(budget.maxTokens! > 2048)
  assert.equal(budget.effort, undefined)
  assert.equal(judgeProbe('thinking', decoded({ usage: { reasoning: 23 } })), 'observed')
  assert.equal(judgeProbe('thinking', decoded({ reasoning: 'provider summary' })), 'observed')
  assert.equal(
    judgeProbe('thinking', decoded({ reasoning: '  ', text: '42', usage: { reasoning: 0 } })),
    'unknown',
  )
})

test('only explicit capability rejections count as unsupported, never auth errors or interruptions', () => {
  for (const [probe, error] of [
    ['vision', 'This model does not support image inputs'],
    ['tools', 'tools is not supported for this model'],
    ['structured', 'Unsupported parameter: response_format'],
    ['thinking', '该模型不支持深度思考'],
  ] as const) {
    assert.equal(judgeProbe(probe, decoded({ status: 'failed', error })), 'unsupported')
  }
  for (const probe of probes) {
    for (const error of ['HTTP 401', 'unsupported authentication', 'service unavailable', 'image too large']) {
      assert.equal(judgeProbe(probe, decoded({ status: 'failed', error })), 'unknown')
    }
    assert.equal(judgeProbe(probe, decoded({ status: 'cancelled', text: 'OK' })), 'unknown')
  }
  for (const error of [
    'HTTP 401 · unsupported authentication for image input',
    'Unsupported media type image/bmp',
  ]) {
    assert.equal(judgeProbe('vision', decoded({ status: 'failed', error })), 'unknown')
  }
})
