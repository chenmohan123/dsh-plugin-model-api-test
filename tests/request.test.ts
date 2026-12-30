import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import type { Draft, Params, Photo, Protocol } from '../src/shared/types.ts'
import { buildHeaders, buildRequest, inferProtocol, modelsUrl } from '../src/protocols/request.ts'

const chat: Draft = { ...defaults(), url: 'https://example.com', model: 'test-model' }
const prefixed = { ...chat, url: 'https://example.com/a/v1/chat/completions' }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRuoAAAAASUVORK5CYII='
const photo: Photo = { name: 'point.png', size: 68, data: `data:image/png;base64,${png}` }
const schema = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
}

function draft(protocol: Protocol, params: Partial<Params> = {}): Draft {
  return { ...chat, protocol, params: { stream: true, ...params } }
}

test('Chat bare origin uses /v1, keeps temperature zero and has no empty or implicit key', () => {
  assert.equal(buildRequest(chat).body.temperature, 0)
  assert.deepEqual(buildRequest({ ...chat, stored: true }), {
    url: 'https://example.com/v1/chat/completions',
    headers: { 'Content-Type': 'application/json' },
    body: {
      model: 'test-model',
      messages: [{ role: 'user', content: '请只回复 OK' }],
      temperature: 0,
      stream: true,
      stream_options: { include_usage: true },
    },
  })
  assert.equal(modelsUrl(prefixed), 'https://example.com/a/v1/models')
  assert.equal(buildRequest(prefixed).url, prefixed.url)
})

test('a complete operation identifies its protocol even with a gateway prefix, trailing slash and query', () => {
  for (const [suffix, protocol] of [
    ['chat/completions', 'chat'],
    ['responses', 'responses'],
    ['messages', 'messages'],
    ['services/aigc/text-generation/generation', 'dashscope'],
    ['services/aigc/multimodal-generation/generation', 'dashscope'],
  ] as const) {
    const url = `https://example.com/gateway/v1/${suffix}/?api-version=1`
    assert.equal(inferProtocol(url), protocol)
    assert.equal(modelsUrl({ ...chat, url, protocol }), 'https://example.com/gateway/v1/models?api-version=1')
    assert.equal(buildRequest({ ...chat, url, protocol }).url, url.replace('/?', '?'))
  }
  for (const url of ['', '/messages', 'http://example.com/v1', 'https://example.com/?path=/messages']) {
    assert.equal(inferProtocol(url), undefined)
  }
})

test('custom roots stay intact and exact addresses bypass operation appending', () => {
  const url = 'http://localhost:8000/compat/?tenant=A%2FB'
  assert.equal(buildRequest({ ...chat, url }).url, 'http://localhost:8000/compat/chat/completions?tenant=A%2FB')
  assert.equal(buildRequest({ ...chat, url, exact: true }).url, url)
  assert.equal(
    buildRequest({ ...chat, url: 'https://example.com/v1/' }).url,
    'https://example.com/v1/chat/completions',
  )
  assert.throws(() => buildRequest({ ...prefixed, protocol: 'messages', exact: true }), /协议/)
})

test('normalization removes repeated trailing versions and operations, preserving exact URLs', () => {
  const d = { ...chat, url: 'https://example.com/a/v1/v1/chat/completions/chat/completions?api-version=1' }
  assert.equal(buildRequest(d).url, 'https://example.com/a/v1/chat/completions?api-version=1')
  assert.equal(modelsUrl(d), 'https://example.com/a/v1/models?api-version=1')
  assert.equal(buildRequest({ ...d, exact: true }).url, d.url)
})

test('DashScope service roots are completed once, with a separate models path', () => {
  for (const suffix of ['/api/v1', '/api/v1/services', '/api/v1/services/aigc']) {
    const d = { ...draft('dashscope'), url: `https://example.com/gateway${suffix}` }
    assert.equal(
      buildRequest(d).url,
      'https://example.com/gateway/api/v1/services/aigc/text-generation/generation',
    )
    assert.equal(modelsUrl(d), 'https://example.com/gateway/api/v1/models')
  }
})

test('Bailian Messages SDK base gets the HTTP version exactly once', () => {
  const base = 'https://example.com/gateway/apps/anthropic'
  for (const suffix of ['', '/v1/', '/v1/messages']) {
    const d = { ...draft('messages'), url: base + suffix }
    assert.equal(buildRequest(d).url, base + '/v1/messages')
    assert.equal(modelsUrl(d), base + '/v1/models')
  }
})

test('query names for token counts are not treated as credentials', () => {
  const d = { ...chat, url: 'https://example.com/v1?max_tokens=16&token_budget=2' }
  assert.equal(buildRequest(d).url, 'https://example.com/v1/chat/completions?max_tokens=16&token_budget=2')
  assert.throws(() => buildRequest({ ...chat, url: 'https://example.com/v1?access_token=test' }), /凭据/)
})

test('invalid URLs, custom headers and JSON report safe diagnostics without echoing input', () => {
  const safe = (error: Error) =>
    /[\u4e00-\u9fff]/.test(error.message) && !error.message.includes('fixture-value')
  for (const url of [
    'file:///fixture-value',
    'https://a:fixture-value@example.com',
    'https://example.com/?api_key=fixture-value',
    'fixture-value',
  ]) {
    assert.throws(() => buildRequest({ ...chat, url }), safe)
  }
  assert.throws(() => modelsUrl({ ...chat, listUrl: 'ftp://example.com/fixture-value' }), safe)
  assert.throws(() => buildHeaders({ ...chat, key: 'fixture-value\r\nx-test: injected' }), safe)
  assert.throws(() => buildHeaders({ ...chat, headers: { 'bad name': 'fixture-value' } }), safe)
  assert.throws(() => buildRequest({ ...chat, raw: '{fixture-value' }), safe)
})

test('list authentication is independent of the model and never forwarded to another origin', () => {
  const d = { ...chat, model: '', key: 'test', headers: { 'X-Project': 'test-project' } }
  assert.deepEqual(buildHeaders(d), { Authorization: 'Bearer test', 'X-Project': 'test-project' })
  assert.deepEqual(buildHeaders({ ...d, auth: 'none' }), { 'X-Project': 'test-project' })
  assert.deepEqual(buildHeaders({ ...d, auth: 'x-api-key' }), {
    'x-api-key': 'test',
    'X-Project': 'test-project',
  })
  const listUrl = 'https://directory.example.com/models?limit=10'
  assert.equal(modelsUrl({ ...d, listUrl }), listUrl)
  assert.deepEqual(buildHeaders({ ...d, listUrl }), {})
  assert.equal(buildRequest({ ...d, model: 'test-model', listUrl }).headers.Authorization, 'Bearer test')
  assert.deepEqual(buildHeaders({ ...d, listUrl: 'https://example.com:443/directory' }), buildHeaders(d))
})

test('Messages defaults to x-api-key and allows version and case-insensitive header overrides', () => {
  const d = { ...draft('messages'), key: 'test' }
  assert.deepEqual(buildHeaders(d), { 'x-api-key': 'test', 'anthropic-version': '2023-06-01' })
  assert.deepEqual(buildHeaders({ ...d, auth: 'bearer', version: 'custom' }), {
    Authorization: 'Bearer test',
    'anthropic-version': 'custom',
  })
  const headers = buildRequest({
    ...d,
    headers: { 'X-Api-Key': 'override', 'content-type': 'application/json; charset=utf-8' },
  }).headers
  assert.equal(new Headers(headers).get('x-api-key'), 'override')
  assert.equal(new Headers(headers).get('content-type'), 'application/json; charset=utf-8')
})

test('Chat keeps prompt JSON as text, omits disabled fields and emits native image blocks', () => {
  const user = ' { "value": 0 }\n'
  const d = draft('chat', {
    stream: false,
    seed: 0,
    topP: 0,
    topK: 0,
    frequencyPenalty: 0,
    presencePenalty: 0,
    repetitionPenalty: 1,
    stop: ['stop'],
    maxTokens: 70,
    maxField: 'max_completion_tokens',
    format: 'json_object',
  })
  assert.deepEqual(buildRequest({ ...d, system: '助手', user, userMode: 'json', images: [photo] }).body, {
    model: 'test-model',
    stream: false,
    messages: [
      { role: 'system', content: '助手' },
      {
        role: 'user',
        content: [
          { type: 'text', text: user },
          { type: 'image_url', image_url: { url: photo.data } },
        ],
      },
    ],
    seed: 0,
    top_p: 0,
    top_k: 0,
    frequency_penalty: 0,
    presence_penalty: 0,
    repetition_penalty: 1,
    stop: ['stop'],
    max_completion_tokens: 70,
    response_format: { type: 'json_object' },
  })
  for (const change of [
    { user: ' ' },
    { model: '' },
    { userMode: 'json' as const },
    { systemMode: 'json' as const, system: '{' },
  ]) {
    assert.throws(() => buildRequest({ ...chat, ...change }))
  }
  assert.deepEqual(buildRequest({ ...chat, user: '', images: [photo] }).body.messages[0].content, [
    { type: 'image_url', image_url: { url: photo.data } },
  ])
})

test('Responses uses instructions, typed input, structured text, reasoning and store=false', () => {
  const tools = [{ type: 'function', name: 'demo', parameters: schema }]
  const d = draft('responses', {
    stream: false,
    effort: 'xhigh',
    maxTokens: 65,
    format: 'json_schema',
    schema,
    tools,
  })
  const wire = buildRequest({ ...d, images: [photo], system: 'rule', user: 'hi' })
  assert.equal(wire.url, 'https://example.com/v1/responses')
  assert.deepEqual(wire.body, {
    model: 'test-model',
    stream: false,
    instructions: 'rule',
    store: false,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'hi' },
          { type: 'input_image', image_url: photo.data },
        ],
      },
    ],
    max_output_tokens: 65,
    reasoning: { effort: 'xhigh' },
    tools,
    text: { format: { type: 'json_schema', name: 'response', schema, strict: true } },
  })
  assert.equal(buildRequest(d).body.input, chat.user)
})

test('Messages encodes base64 without a data URL, stop sequences, adaptive thinking and required output cap', () => {
  const tools = [{ name: 'demo', input_schema: schema }]
  const d = draft('messages', {
    thinking: 'on',
    effort: 'high',
    format: 'json_schema',
    schema,
    stop: ['!'],
    tools,
  })
  assert.deepEqual(buildRequest({ ...d, system: 'rule', user: 'hi', images: [photo] }).body, {
    model: 'test-model',
    stream: true,
    system: 'rule',
    max_tokens: 1024,
    stop_sequences: ['!'],
    tools,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
          { type: 'text', text: 'hi' },
        ],
      },
    ],
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: { type: 'json_schema', schema } },
  })
  assert.deepEqual(
    buildRequest(draft('messages', { thinking: 'on', budget: 1024, maxTokens: 2048 })).body.thinking,
    { type: 'enabled', budget_tokens: 1024 },
  )
  assert.deepEqual(buildRequest(draft('messages', { thinking: 'off' })).body.thinking, { type: 'disabled' })
})

test('DashScope HTTP streaming is in headers and generation settings belong to parameters', () => {
  const tools = [{ type: 'function', function: { name: 'demo', parameters: schema } }]
  const d = draft('dashscope', {
    thinking: 'on',
    budget: 0,
    maxTokens: 90,
    maxField: 'max_completion_tokens',
    temperature: 0,
    tools,
    extra: { parameters: { tool_choice: 'auto', incremental_output: false } },
  })
  const wire = buildRequest({ ...d, key: 'test', system: 'rule' })
  assert.equal(wire.url, 'https://example.com/api/v1/services/aigc/text-generation/generation')
  assert.equal(modelsUrl(d), 'https://example.com/api/v1/models')
  assert.equal(wire.headers['X-DashScope-SSE'], 'enable')
  assert.equal(wire.headers.Authorization, 'Bearer test')
  assert.equal(buildHeaders(d)['X-DashScope-SSE'], undefined)
  assert.deepEqual(wire.body, {
    model: 'test-model',
    input: {
      messages: [
        { role: 'system', content: 'rule' },
        { role: 'user', content: chat.user },
      ],
    },
    parameters: {
      result_format: 'message',
      incremental_output: false,
      enable_thinking: true,
      chat_template_kwargs: { enable_thinking: true },
      thinking_budget: 0,
      max_completion_tokens: 90,
      temperature: 0,
      tools,
      tool_choice: 'auto',
    },
  })
})

test('DashScope picks multimodal input from path, model, mode or images and rejects text-only endpoint conflicts', () => {
  const d = draft('dashscope', { stream: false, effort: 'high' })
  const url = 'https://example.com/api/v1/services/aigc/multimodal-generation/generation'
  const textUrl = 'https://example.com/api/v1/services/aigc/text-generation/generation'
  for (const patch of [
    { url },
    { model: 'qwen3-vl-plus' },
    { dashMode: 'multimodal' as const },
    { images: [photo] },
  ]) {
    const wire = buildRequest({ ...d, url: 'https://example.com/api/v1', ...patch })
    assert.equal(wire.url, url)
    assert.equal(wire.headers['X-DashScope-SSE'], undefined)
    assert.deepEqual(wire.body.parameters, { result_format: 'message', reasoning_effort: 'high' })
  }
  const wire = buildRequest({ ...d, system: 'rule', images: [photo] })
  assert.deepEqual(wire.body.input.messages, [
    { role: 'system', content: [{ text: 'rule' }] },
    { role: 'user', content: [{ image: photo.data }, { text: chat.user }] },
  ])
  assert.throws(() => buildRequest({ ...d, url: textUrl, images: [photo] }), /多模态/)
  assert.throws(() => buildRequest({ ...d, dashMode: 'text', images: [photo] }), /多模态/)
  assert.throws(() => buildRequest({ ...d, dashMode: 'text', url }), /多模态/)
})

test('streaming Chat requests usage unless explicitly disabled or omitted; other protocols and raw bodies stay intact', () => {
  assert.deepEqual(buildRequest(draft('chat')).body.stream_options, { include_usage: true })
  assert.deepEqual(buildRequest(draft('chat', { includeUsage: false })).body.stream_options, {
    include_usage: false,
  })
  assert.ok(!('stream_options' in buildRequest(draft('chat', { includeUsage: 'omit' })).body))
  for (const d of [
    draft('chat', { stream: false }),
    draft('responses'),
    draft('messages'),
    draft('dashscope'),
  ]) {
    const { body } = buildRequest(d)
    assert.ok(!('stream_options' in body))
    assert.ok(!('stream_options' in (body.parameters ?? {})))
  }
  const raw = { model: chat.model, stream: true, messages: [{ role: 'user', content: 'hello' }] }
  assert.deepEqual(buildRequest({ ...chat, raw: JSON.stringify(raw) }).body, raw)
})

test('usage follows the effective stream flag and respects explicitly supplied stream options', () => {
  const body = (params: Partial<Params>) => buildRequest(draft('chat', params)).body
  assert.deepEqual(body({ extra: { stream_options: { other: 1 } } }).stream_options, {
    include_usage: true,
    other: 1,
  })
  assert.deepEqual(body({ extra: { stream_options: { include_usage: false } } }).stream_options, {
    include_usage: false,
  })
  assert.ok(!('stream_options' in body({ extra: { stream: false } })))
  assert.deepEqual(body({ stream: false, extra: { stream: true } }).stream_options, { include_usage: true })
})

test('Chat thinking switch drives both enable_thinking fields and effort stays independent', () => {
  const body = (params: Partial<Params>) => buildRequest(draft('chat', params)).body
  assert.equal(body({ thinking: 'on' }).enable_thinking, true)
  assert.deepEqual(body({ thinking: 'on' }).chat_template_kwargs, { enable_thinking: true })
  assert.equal(body({ thinking: 'off' }).enable_thinking, false)
  assert.deepEqual(body({ thinking: 'off' }).chat_template_kwargs, { enable_thinking: false })
  assert.equal(body({ thinking: 'off' }).reasoning_effort, undefined)
  assert.equal(body({ thinking: 'on', effort: 'none' }).reasoning_effort, 'none')
  assert.equal(body({ thinking: 'on', effort: 'none' }).enable_thinking, true)
  assert.equal(body({ thinking: 'off', effort: 'none' }).reasoning_effort, 'none')
  assert.equal(body({ thinking: 'off' }).reasoning_effort, undefined)
  assert.equal(body({ effort: 'none' }).reasoning_effort, 'none')
  assert.equal(body({ effort: 'none' }).enable_thinking, undefined)
  assert.equal(body({ effort: 'custom' }).reasoning_effort, 'custom')
  assert.equal(body({ effort: 'custom' }).enable_thinking, undefined)
  assert.equal(body({ thinking: 'on', thinkingFormat: 'effort' }).reasoning_effort, undefined)
  assert.equal(body({ thinking: 'on', thinkingFormat: 'effort' }).enable_thinking, true)
  assert.equal(body({ thinking: 'on', thinkingFormat: 'qwen', effort: 'high' }).reasoning_effort, 'high')
  assert.equal(body({ thinking: 'on', thinkingFormat: 'qwen' }).enable_thinking, true)
  assert.deepEqual(body({ thinking: 'on', thinkingFormat: 'qwen' }).chat_template_kwargs, {
    enable_thinking: true,
  })
  assert.deepEqual(body({ thinkingFormat: 'deepseek', thinking: 'off' }).thinking, { type: 'disabled' })
  assert.deepEqual(body({ thinkingFormat: 'deepseek', thinking: 'on', effort: 'high' }).thinking, {
    type: 'enabled',
  })
  assert.equal(body({ thinkingFormat: 'deepseek', effort: 'none' }).reasoning_effort, 'none')
  assert.deepEqual(body({ includeUsage: false }).stream_options, { include_usage: false })
  const responsesOff = buildRequest(draft('responses', { thinking: 'off' })).body
  assert.equal(responsesOff.reasoning, undefined)
  const responsesNone = buildRequest(draft('responses', { thinking: 'on', effort: 'none' })).body
  assert.deepEqual(responsesNone.reasoning, { effort: 'none' })
  const dash = (params: Partial<Params>) => buildRequest(draft('dashscope', params)).body.parameters
  assert.deepEqual(dash({ thinking: 'off' }), {
    result_format: 'message',
    incremental_output: true,
    enable_thinking: false,
    chat_template_kwargs: { enable_thinking: false },
  })
  assert.deepEqual(dash({ thinking: 'on', effort: 'none' }), {
    result_format: 'message',
    incremental_output: true,
    enable_thinking: true,
    chat_template_kwargs: { enable_thinking: true },
    reasoning_effort: 'none',
  })
  assert.deepEqual(dash({ effort: 'none' }), {
    result_format: 'message',
    incremental_output: true,
    reasoning_effort: 'none',
  })
})

test('mutually exclusive, unsupported or invalid options give an actionable field error', () => {
  const cases: [Protocol, Partial<Params>, RegExp][] = [
    ['chat', { thinking: 'off', budget: 0 }, /思考/],
    ['chat', { stream: false, includeUsage: true }, /流式/],
    ['chat', { maxTokens: 128, maxField: 'model' }, /长度|上限/],
    ['chat', { maxTokens: 128, extra: { max_completion_tokens: 100 } }, /长度|上限/],
    ['responses', { budget: 1024 }, /预算/],
    ['responses', { stop: ['!'] }, /stop/],
    ['responses', { topK: 1 }, /top_k/],
    ['messages', { format: 'json_object' }, /json_object/],
    ['messages', { budget: 1024 }, /max_tokens/],
    ['messages', { budget: 512, maxTokens: 2048 }, /1024/],
    ['messages', { budget: 1024, effort: 'high', maxTokens: 2048 }, /预算/],
    ['dashscope', { includeUsage: true }, /用量/],
    ['dashscope', { format: 'json_schema' }, /Schema/],
  ]
  for (const [protocol, params, match] of cases)
    assert.throws(() => buildRequest(draft(protocol, params)), match)
  const wire = buildRequest(draft('chat', { maxTokens: 12, maxField: 'length_limit' }))
  assert.equal(wire.body.length_limit, 12)
  assert.equal(wire.body.max_tokens, undefined)
})

test('extra merges objects recursively and replaces arrays without mutating form or sharing references', () => {
  const d = draft('chat', {
    format: 'json_schema',
    schema,
    stop: ['first'],
    includeUsage: true,
    extra: {
      stream_options: { extra_usage: true },
      stop: ['last'],
      tools: [{ type: 'function', function: { name: 'demo' } }],
      tool_choice: 'auto',
      response_format: { json_schema: { name: 'demo' } },
    },
  })
  const before = structuredClone(d)
  const { body } = buildRequest(d)
  assert.deepEqual(body.response_format, {
    type: 'json_schema',
    json_schema: { name: 'demo', strict: true, schema },
  })
  assert.deepEqual(body.stream_options, { include_usage: true, extra_usage: true })
  assert.deepEqual(body.stop, ['last'])
  assert.equal(body.tool_choice, 'auto')
  assert.equal(body.tools[0].function.name, 'demo')
  body.tools[0].function.name = 'changed'
  body.response_format.json_schema.schema.required.push('new')
  assert.deepEqual(d, before)
})

test('extra cannot change target, credentials, session, input or prototype, even in DashScope parameters', () => {
  for (const extra of [
    { model: 'other' },
    { messages: [] },
    { prompt: 'other' },
    { input: { messages: [] } },
    { system: 'other' },
    { instructions: 'other' },
    { api_key: 'fixture-value' },
    { headers: { Authorization: 'fixture-value' } },
    { parameters: { session_id: 'abc' } },
    { parameters: { messages: [] } },
    JSON.parse('{"__proto__":{"changed":true}}'),
    { previous_response_id: 'old' },
    { conversation: 'old' },
    { store: true },
    [],
  ]) {
    assert.throws(() => buildRequest(draft('dashscope', { extra })), /额外|会话|单轮/)
  }
})

test('only inert function declarations are accepted across form, extra and raw input', () => {
  assert.throws(() => buildRequest(draft('responses', { tools: [{ type: 'web_search' }] })), /工具/)
  for (const extra of [
    { mcp_servers: [{ name: 'example' }] },
    { tools: [{ type: 'code_execution_20250522' }] },
  ]) {
    assert.throws(() => buildRequest(draft('messages', { extra })), /工具/)
  }
  for (const parameters of [
    { enable_search: true },
    { enable_code_interpreter: true },
    { tools: [{ type: 'web_search' }] },
  ]) {
    assert.throws(() => buildRequest(draft('dashscope', { extra: { parameters } })), /工具/)
  }
  const raw = JSON.stringify({
    model: chat.model,
    input: 'hi',
    tools: [{ type: 'mcp', server_label: 'example' }],
  })
  assert.throws(() => buildRequest({ ...draft('responses'), raw }), /工具/)
})

test('raw DashScope rejects ambiguous input, including simultaneous prompt and messages', () => {
  const d = draft('dashscope')
  const messages = [{ role: 'user', content: 'hi' }]
  for (const input of [
    { messages, prompt: 'other' },
    { messages, session_id: 'old' },
  ]) {
    const raw = JSON.stringify({ model: chat.model, input })
    assert.throws(() => buildRequest({ ...d, raw }), /单轮/)
  }
})

test('raw mode uses only the edited body, keeps explicit nonstreaming and enforces the selected model', () => {
  const raw = JSON.stringify({ model: chat.model, stream: false, input: 'hello' })
  const wire = buildRequest({ ...draft('responses', { temperature: 0.5 }), user: '', images: [photo], raw })
  assert.deepEqual(wire.body, { model: chat.model, stream: false, input: 'hello', store: false })
  assert.throws(
    () =>
      buildRequest({
        ...chat,
        raw: JSON.stringify({ model: 'another', messages: [{ role: 'user', content: 'x' }] }),
      }),
    /模型/,
  )
  assert.throws(() => buildRequest({ ...chat, raw: '[]' }), /JSON/)
  assert.throws(() => buildRequest({ ...chat, raw: '' }), /JSON/)
})

test('Responses rejects both server-side history references and inline history or tool results', () => {
  const d = draft('responses')
  const user = { role: 'user', content: 'hi' }
  for (const fields of [
    { store: true },
    { previous_response_id: 'old' },
    { conversation: { id: 'old' } },
    { session_id: 'old' },
    { input: [user, user] },
    { input: [{ role: 'assistant', content: 'hello' }, user] },
    { input: [{ type: 'item_reference', id: 'old' }] },
    { input: [{ type: 'function_call_output', output: 'result' }] },
    { input: [{ role: 'user', content: [{ type: 'output_text', text: 'old' }] }] },
    { input: [{ role: 'user', type: 'message', id: 'msg_old', content: 'hello' }] },
  ]) {
    const raw = JSON.stringify({ model: chat.model, input: 'hello', ...fields })
    assert.throws(() => buildRequest({ ...d, raw }), /单轮|历史|会话|store|输入/)
  }
})

test('raw message formats round trip and all reject multi-turn, tool results and empty user input', () => {
  for (const protocol of ['chat', 'messages', 'responses', 'dashscope'] as const) {
    const d = { ...draft(protocol), system: 'rule', images: [photo] }
    const wire = buildRequest(d)
    assert.deepEqual(buildRequest({ ...d, raw: JSON.stringify(wire.body) }), wire)
  }
  for (const protocol of ['chat', 'messages', 'dashscope'] as const) {
    const d = draft(protocol)
    const user = { role: 'user', content: 'hello' }
    for (const messages of [
      [],
      [user, user],
      [user, { role: 'assistant', content: 'answer' }],
      [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old' }] }],
      [{ role: 'user', content: ' ' }],
    ]) {
      const fields = protocol === 'dashscope' ? { input: { messages } } : { messages }
      const raw = JSON.stringify({ model: chat.model, max_tokens: 100, ...fields })
      assert.throws(() => buildRequest({ ...d, raw }))
    }
  }
})

test('image checks enforce byte length, content signature, allowed formats, count and base64 in both modes', () => {
  for (const images of [
    [{ ...photo, size: 1 }],
    [{ ...photo, data: photo.data.replace('png', 'jpeg') }],
    [{ ...photo, data: 'data:image/png;base64,!!!!', size: 3 }],
    [{ ...photo, data: 'data:image/png;base64,YWJj', size: 3 }],
    [{ ...photo, data: 'https://example.com/a.png' }],
    Array(9).fill(photo),
  ]) {
    assert.throws(() => buildRequest({ ...chat, images }), /图片/)
  }
  const content = [{ type: 'image_url', image_url: { url: photo.data.replace('png', 'webp') } }]
  const raw = JSON.stringify({ model: chat.model, messages: [{ role: 'user', content }] })
  assert.throws(() => buildRequest({ ...chat, raw }), /图片/)
})

test('size limits use decoded bytes per image and across the request', () => {
  const size = 7 * 1024 * 1024
  const bytes = Buffer.alloc(size)
  Buffer.from(png, 'base64').copy(bytes)
  const large = { ...photo, size, data: `data:image/png;base64,${bytes.toString('base64')}` }
  assert.throws(() => buildRequest({ ...draft('messages'), images: [large] }), /5 MiB/)
  assert.throws(() => buildRequest({ ...chat, images: [large, large, large] }), /20 MiB/)
  assert.throws(
    () =>
      buildRequest({
        ...chat,
        images: [{ ...large, size: size * 2, data: large.data + 'A'.repeat(8 * 1024 * 1024) }],
      }),
    /10 MiB/,
  )
})
