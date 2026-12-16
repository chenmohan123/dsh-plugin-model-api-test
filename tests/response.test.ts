import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeResponse } from '../src/protocols/response.ts'
import type { Piece, Protocol } from '../src/shared/types.ts'

async function decode(protocol: Protocol, response: Response, incremental?: boolean) {
  const events: Piece[] = []
  const result = await decodeResponse(response, protocol, (event) => events.push(event), incremental)
  return { result, events }
}

function stream(body: string, type = 'text/event-stream', chunkSize = 1) {
  const bytes = new TextEncoder().encode(body)
  let offset = 0
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (offset === bytes.length) return controller.close()
        const chunk = bytes.subarray(offset, offset + chunkSize)
        offset += chunk.length
        controller.enqueue(chunk)
      },
    }),
    { headers: { 'content-type': type } },
  )
}

function event(data: unknown, name = '') {
  return `${name ? `event: ${name}\n` : ''}data: ${JSON.stringify(data)}\n\n`
}

test('ordinary Chat JSON preserves the raw reply without starting a stream timer', async () => {
  const raw = JSON.stringify(
    {
      id: 'chat-1',
      model: 'returned-model',
      choices: [
        {
          message: { role: 'assistant', reasoning_content: '想', content: '你好' },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: 12,
        completion_tokens: 6,
        total_tokens: 18,
        prompt_tokens_details: { cached_tokens: 8 },
        completion_tokens_details: { reasoning_tokens: 4 },
      },
    },
    null,
    2,
  )
  const { result, events } = await decode(
    'chat',
    new Response(raw, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-request-id': 'req-1' },
    }),
  )
  assert.equal(result.status, 'success')
  assert.equal(result.finish, 'stop')
  assert.equal(result.streamed, false)
  assert.equal(result.raw, raw)
  assert.equal(result.text, '你好')
  assert.equal(result.reasoning, '想')
  assert.deepEqual(result.usage, { input: 12, output: 6, total: 18, cached: 8, reasoning: 4 })
  assert.equal(result.model, 'returned-model')
  assert.equal(result.requestId, 'req-1')
  assert.deepEqual(events, [])
})

test('Responses JSON returns public summaries, output text, tool objects and incomplete details', async () => {
  const { result } = await decode(
    'responses',
    Response.json({
      id: 'resp-1',
      model: 'r',
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [
        { type: 'reasoning', encrypted_content: 'opaque', summary: [{ type: 'summary_text', text: '摘要' }] },
        { type: 'message', content: [{ type: 'output_text', text: '部分' }] },
        { type: 'function_call', call_id: 'a', name: 'echo', arguments: '{"x":1}' },
      ],
      usage: {
        input_tokens: 10,
        output_tokens: 6,
        input_tokens_details: { cached_tokens: 4 },
        output_tokens_details: { reasoning_tokens: 2 },
      },
    }),
  )
  assert.equal(result.status, 'truncated')
  assert.equal(result.finish, 'max_output_tokens')
  assert.equal(result.text, '部分')
  assert.equal(result.reasoning, '摘要')
  assert.deepEqual(result.tools, [{ type: 'function_call', call_id: 'a', name: 'echo', arguments: '{"x":1}' }])
  assert.deepEqual(result.usage, { input: 10, output: 6, reasoning: 2, cached: 4, total: 16 })
})

test('Messages JSON counts separate cache fields once and keeps tool-only answers', async () => {
  const { result } = await decode(
    'messages',
    Response.json({
      id: 'msg-1',
      type: 'message',
      stop_reason: 'tool_use',
      content: [
        { type: 'redacted_thinking', data: 'opaque' },
        { type: 'tool_use', id: 'b', name: 'echo', input: { x: 1 } },
      ],
      usage: { input_tokens: 3, cache_read_input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 6 },
    }),
  )
  assert.equal(result.status, 'success')
  assert.equal(result.finish, 'tool_use')
  assert.equal(result.text, '')
  assert.equal(result.reasoning, '')
  assert.deepEqual(result.tools, [{ type: 'tool_use', id: 'b', name: 'echo', input: { x: 1 } }])
  assert.deepEqual(result.usage, { input: 18, cached: 10, cacheWrite: 5, output: 6, total: 24 })
})

test('DashScope JSON decodes text and multimodal message envelopes', async () => {
  const { result } = await decode(
    'dashscope',
    Response.json({
      request_id: 'dash-1',
      output: {
        text: null,
        choices: [
          {
            finish_reason: 'length',
            message: {
              content: [{ text: '图' }, { text: '片' }],
              reasoning_content: '思考',
            },
          },
        ],
      },
      usage: {
        input_tokens: 7,
        output_tokens: 6,
        prompt_tokens_details: { cached_tokens: 3 },
        output_tokens_details: { reasoning_tokens: 2 },
      },
    }),
  )
  assert.equal(result.status, 'truncated')
  assert.equal(result.requestId, 'dash-1')
  assert.equal(result.text, '图片')
  assert.equal(result.reasoning, '思考')
  assert.deepEqual(result.usage, { input: 7, output: 6, total: 13, cached: 3, reasoning: 2 })
  const plain = await decode('dashscope', Response.json({ output: { text: 'OK', finish_reason: 'stop' } }))
  assert.equal(plain.result.text, 'OK')
  assert.equal(plain.result.status, 'success')
})

test('refusals, protocol errors, malformed bodies and empty HTTP 200 replies cannot look successful', async () => {
  for (const [protocol, body] of [
    ['chat', { choices: [{ message: { content: null, refusal: 'declined' }, finish_reason: 'stop' }] }],
    [
      'responses',
      {
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'declined' }] }],
      },
    ],
    ['messages', { type: 'message', content: [], stop_reason: 'refusal' }],
    ['dashscope', { output: { text: '', finish_reason: 'content_filter' } }],
  ] as const) {
    const { result } = await decode(protocol, Response.json(body))
    assert.equal(result.status, 'refused', protocol)
    if (protocol === 'responses' || protocol === 'chat') assert.equal(result.text, 'declined')
  }
  for (const [protocol, body] of [
    ['chat', { error: { type: 'bad_request', message: 'bad option' } }],
    ['responses', { status: 'failed', error: { code: 'invalid', message: 'bad option' } }],
    ['messages', { type: 'error', error: { type: 'api_error', message: 'bad option' } }],
    ['dashscope', { code: 'InvalidParameter', message: 'bad option', request_id: 'dash-err' }],
  ] as const) {
    const { result } = await decode(protocol, Response.json(body))
    assert.equal(result.status, 'failed', protocol)
    assert.match(result.error!, /bad option/)
  }
  for (const raw of [
    '<html>bad gateway</html>',
    '',
    'null',
    '{"choices":[]}',
    '{"choices":[{"message":{"content":""}}]}',
  ]) {
    const { result } = await decode('chat', new Response(raw))
    assert.equal(result.status, 'failed')
    assert.ok(result.error)
    assert.equal(result.raw, raw)
  }
})

test('Chat SSE keeps exact multiline CRLF frames, UTF-8 content and trailing usage after the finish reason', async () => {
  const sse = [
    ': heartbeat\n\n',
    'data:\n\n',
    event({ choices: [{ delta: { role: 'assistant', content: '' } }] }),
    'id: 42\ndata: {"choices":[\ndata: {"delta":{"reasoning_content":"思考"}}]}\n\n',
    event({ choices: [{ index: 0, delta: { content: '你' } }] }),
    event({ choices: [{ index: 0, delta: { content: '好' }, finish_reason: 'stop' }] }),
    event({ choices: [], usage: { prompt_tokens: 2, completion_tokens: 6 } }),
    'data: [DONE]\n\n',
  ]
    .join('')
    .replaceAll('\n', '\r\n')
  const { result, events } = await decode('chat', stream(sse, 'text/event-stream; charset=UTF-8'), false)
  assert.equal(result.status, 'success')
  assert.equal(result.streamed, true)
  assert.equal(result.raw, undefined)
  assert.equal(result.text, '你好')
  assert.equal(result.reasoning, '思考')
  assert.equal(result.usage.output, 6)
  assert.deepEqual(
    events.filter((e) => e.type !== 'raw'),
    [
      { type: 'reasoning', value: '思考' },
      { type: 'text', value: '你' },
      { type: 'text', value: '好' },
    ],
  )
  assert.equal(
    events
      .filter((e) => e.type === 'raw')
      .map((e) => e.value)
      .join(''),
    sse,
  )
})

test('Chat reassembles interleaved tool arguments by call index without inventing text', async () => {
  const { result } = await decode(
    'chat',
    stream(
      event({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'a', type: 'function', function: { name: 'echo', arguments: '{"a":' } },
                { index: 1, id: 'b', type: 'function', function: { name: 'other', arguments: '{' } },
              ],
            },
          },
        ],
      }) +
        event({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 1, function: { arguments: '}' } },
                  { index: 0, function: { arguments: '1}' } },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }) +
        'data: [DONE]\n\n',
    ),
  )
  assert.equal(result.status, 'success')
  assert.equal(result.text, '')
  assert.deepEqual(result.tools, [
    { index: 0, id: 'a', type: 'function', function: { name: 'echo', arguments: '{"a":1}' } },
    { index: 1, id: 'b', type: 'function', function: { name: 'other', arguments: '{}' } },
  ])
})

test('Responses named events stream before completion and do not repeat the final text or summary', async () => {
  const sse =
    event({ response: { id: 'resp_1', model: 'actual', status: 'in_progress' } }, 'response.created') +
    event({ delta: '可见摘要', output_index: 0 }, 'response.reasoning_summary_text.delta') +
    event({ text: '可见摘要', output_index: 0 }, 'response.reasoning_summary_text.done') +
    event({ type: 'response.output_text.delta', delta: 'OK', output_index: 1 }) +
    event({ type: 'response.output_text.done', text: 'OK', output_index: 1 }) +
    event(
      {
        response: {
          status: 'completed',
          usage: { output_tokens: 6 },
          output: [
            { type: 'reasoning', summary: [{ type: 'summary_text', text: '可见摘要' }] },
            { type: 'message', content: [{ type: 'output_text', text: 'OK' }] },
            { type: 'function_call', name: 'echo', arguments: '{}' },
          ],
        },
      },
      'response.completed',
    )
  const { result, events } = await decode('responses', stream(sse))
  assert.equal(result.status, 'success')
  assert.equal(result.text, 'OK')
  assert.equal(result.model, 'actual')
  assert.equal(result.reasoning, '可见摘要')
  assert.equal(result.usage.output, 6)
  assert.deepEqual(result.tools, [{ type: 'function_call', name: 'echo', arguments: '{}' }])
  assert.deepEqual(
    events.filter((e) => e.type !== 'raw'),
    [
      { type: 'reasoning', value: '可见摘要' },
      { type: 'text', value: 'OK' },
    ],
  )
  assert.equal(events[2].type, 'reasoning')
})

test('Responses completion alone can supply the answer and incomplete streams retain partial output', async () => {
  const { result } = await decode(
    'responses',
    stream(
      event({
        type: 'response.completed',
        response: {
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
        },
      }),
    ),
  )
  assert.equal(result.status, 'success')
  assert.equal(result.text, 'OK')
  const partial = await decode(
    'responses',
    stream(
      event({ type: 'response.output_text.delta', delta: 'part' }) +
        event({
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'max_output_tokens' } },
        }),
    ),
  )
  assert.equal(partial.result.status, 'truncated')
  assert.equal(partial.result.text, 'part')
})

test('Responses completed output corrects partial deltas without duplicating pieces', async () => {
  const { result, events } = await decode(
    'responses',
    stream(
      event({ type: 'response.output_text.delta', delta: 'O', output_index: 0 }) +
        event({
          type: 'response.completed',
          response: {
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
          },
        }),
    ),
  )
  assert.equal(result.text, 'OK')
  assert.deepEqual(
    events.filter((e) => e.type === 'text'),
    [
      { type: 'text', value: 'O' },
      { type: 'text', value: 'OK', replace: true },
    ],
  )
})

test('empty or still-in-progress Responses events cannot turn an interrupted stream into success', async () => {
  for (const frame of [{}, { status: 'in_progress' }, { usage: { output_tokens: 4 } }]) {
    const { result } = await decode(
      'responses',
      stream(event({ type: 'response.output_text.delta', delta: 'partial' }) + event(frame)),
    )
    assert.equal(result.status, 'interrupted')
  }
})

test('a Responses JSON snapshot still in progress does not count as completed output', async () => {
  const { result } = await decode('responses', Response.json({ status: 'in_progress', output_text: 'partial' }))
  assert.equal(result.status, 'interrupted')
  assert.equal(result.text, 'partial')
  assert.equal(result.finish, 'in_progress')
})

test('terminal Responses and Messages events end timing without waiting for the socket to close', async () => {
  for (const [protocol, body] of [
    ['responses', event({ type: 'response.completed', response: { status: 'completed', output_text: 'OK' } })],
    [
      'messages',
      event({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'OK' } }) +
        event({ type: 'message_stop' }),
    ],
  ] as const) {
    let cancelled = false
    const response = new Response(
      new ReadableStream(
        {
          start(controller) {
            controller.enqueue(new TextEncoder().encode(body))
          },
          pull(controller) {
            controller.error(new Error('unexpected read beyond terminal event'))
          },
          cancel() {
            cancelled = true
          },
        },
        { highWaterMark: 0 },
      ),
      { headers: { 'content-type': 'text/event-stream' } },
    )
    const { result } = await decode(protocol, response)
    assert.equal(result.status, 'success')
    assert.equal(result.text, 'OK')
    assert.ok(cancelled)
  }
})

test('Responses keeps streamed function arguments when the completed object omits output', async () => {
  const { result } = await decode(
    'responses',
    stream(
      event({
        type: 'response.output_item.added',
        output_index: 0,
        item: { type: 'function_call', name: 'echo', id: 'c', arguments: '' },
      }) +
        event({ type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"x":' }) +
        event({ type: 'response.function_call_arguments.delta', output_index: 0, delta: '3}' }) +
        event({ type: 'response.completed', response: { status: 'completed' } }),
    ),
  )
  assert.equal(result.status, 'success')
  assert.deepEqual(result.tools, [{ type: 'function_call', name: 'echo', id: 'c', arguments: '{"x":3}' }])
})

test('Messages SSE combines content blocks by index, ignores signatures and keeps cumulative usage', async () => {
  const sse =
    event({
      type: 'message_start',
      message: {
        id: 'm',
        model: 'claude',
        usage: {
          input_tokens: 1,
          cache_creation_input_tokens: 2,
          cache_read_input_tokens: 3,
          output_tokens: 1,
        },
      },
    }) +
    event({ type: 'ping' }) +
    event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }) +
    event({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '思路' } }) +
    event({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'opaque' } }) +
    event({ type: 'content_block_stop', index: 0 }) +
    event({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '你' } }) +
    event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '好' } }) +
    event({ type: 'content_block_stop', index: 1 }) +
    event({
      type: 'content_block_start',
      index: 2,
      content_block: { type: 'tool_use', name: 'echo', input: {} },
    }) +
    event({
      type: 'content_block_delta',
      index: 2,
      delta: { type: 'input_json_delta', partial_json: '{"x":' },
    }) +
    event({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '1}' } }) +
    event({ type: 'content_block_stop', index: 2 }) +
    event({ delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 6 } }, 'message_delta') +
    event({ type: 'message_stop' })
  const { result, events } = await decode('messages', stream(sse))
  assert.equal(result.status, 'success')
  assert.equal(result.finish, 'tool_use')
  assert.equal(result.text, '你好')
  assert.equal(result.reasoning, '思路')
  assert.equal(result.model, 'claude')
  assert.deepEqual(result.tools, [{ type: 'tool_use', name: 'echo', input: { x: 1 } }])
  assert.deepEqual(result.usage, { input: 6, cached: 3, cacheWrite: 2, output: 6, total: 12 })
  assert.deepEqual(
    events.filter((e) => e.type !== 'raw').map((e) => e.value),
    ['思路', '你', '好'],
  )
})

test('DashScope NDJSON replaces cumulative snapshots and preserves a final line without a newline', async () => {
  const raw = [
    {
      output: { choices: [{ message: { reasoning_content: '想', content: '你' }, finish_reason: 'null' }] },
      usage: { input_tokens: 4, output_tokens: 3 },
    },
    {
      output: { choices: [{ message: { reasoning_content: '想到', content: '你好' }, finish_reason: 'stop' }] },
      usage: { input_tokens: 4, output_tokens: 6 },
    },
  ]
    .map((frame) => JSON.stringify(frame))
    .join('\n\n')
  const { result, events } = await decode('dashscope', stream(raw, 'application/x-ndjson'), false)
  assert.equal(result.streamed, true)
  assert.equal(result.status, 'success')
  assert.equal(result.text, '你好')
  assert.equal(result.reasoning, '想到')
  assert.deepEqual(result.usage, { input: 4, output: 6, total: 10 })
  assert.ok(events.filter((e) => e.type !== 'raw').every((e) => e.replace))
  assert.deepEqual(
    events.filter((e) => e.type === 'text').map((e) => e.value),
    ['你', '你好'],
  )
  assert.equal(
    events
      .filter((e) => e.type === 'raw')
      .map((e) => e.value)
      .join(''),
    raw,
  )
})

test('DashScope SSE defaults to incremental output and adds explicitly incremental usage only', async () => {
  const { result } = await decode(
    'dashscope',
    stream(
      event(
        {
          output: { text: '哈', finish_reason: null },
          usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 },
        },
        'result',
      ) + event({ output: { text: '哈', finish_reason: 'stop' }, usage_delta: { output_tokens: 2 } }, 'result'),
    ),
  )
  assert.equal(result.text, '哈哈')
  assert.equal(result.status, 'success')
  assert.deepEqual(result.usage, { input: 3, output: 3, total: 6 })
})

test('DashScope streamed tool calls preserve the name across empty continuation fields', async () => {
  const { result } = await decode(
    'dashscope',
    stream(
      event({
        output: {
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    index: 0,
                    type: 'function',
                    id: 't',
                    function: { name: 'probe_echo', arguments: '{"ok":' },
                  },
                ],
              },
            },
          ],
        },
      }) +
        event({
          output: {
            choices: [
              {
                finish_reason: 'tool_calls',
                message: { tool_calls: [{ index: 0, id: '', function: { name: '', arguments: 'true}' } }] },
              },
            ],
          },
        }),
    ),
  )
  assert.equal(result.status, 'success')
  assert.deepEqual(result.tools, [
    { index: 0, type: 'function', id: 't', function: { name: 'probe_echo', arguments: '{"ok":true}' } },
  ])
})

test('EOF before protocol termination marks partial text interrupted for each stream format', async () => {
  for (const [protocol, frame] of [
    ['chat', { choices: [{ delta: { content: 'partial' } }] }],
    ['responses', { type: 'response.output_text.delta', delta: 'partial' }],
    ['messages', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } }],
    ['dashscope', { output: { text: 'partial', finish_reason: 'null' } }],
  ] as const) {
    const { result: broken } = await decode(protocol, stream(event(frame)))
    assert.notEqual(broken.status, 'success')
    assert.equal(broken.status, 'interrupted', protocol)
    assert.equal(broken.text, 'partial')
    assert.ok(broken.error)
  }
})

test('in-band errors override prior finish reasons and retain previously emitted content', async () => {
  const { result, events } = await decode(
    'chat',
    stream(
      event({ choices: [{ delta: { content: 'partial' }, finish_reason: 'stop' }] }) +
        event({ error: { code: 'overload', message: 'try later' } }) +
        'data: [DONE]\n\n',
    ),
  )
  assert.equal(result.status, 'failed')
  assert.equal(result.text, 'partial')
  assert.match(result.error!, /try later/)
  assert.deepEqual(
    events.filter((e) => e.type === 'text'),
    [{ type: 'text', value: 'partial' }],
  )
  const failed = await decode(
    'responses',
    stream(
      event({
        type: 'response.failed',
        response: {
          error: { message: 'rejected' },
          status: 'failed',
        },
      }),
    ),
  )
  assert.equal(failed.result.status, 'failed')
  assert.match(failed.result.error!, /rejected/)
  const malformed = await decode('messages', stream('event: error\ndata: upstream failure\n\n'))
  assert.equal(malformed.result.status, 'failed')
  assert.match(malformed.result.error!, /upstream failure/)
})

test('an empty named error frame is still a protocol failure', async () => {
  const { result } = await decode(
    'chat',
    stream(
      event({ choices: [{ delta: { content: 'partial' }, finish_reason: 'stop' }] }) +
        'event: error\ndata:\n\n',
    ),
  )
  assert.equal(result.status, 'failed')
  assert.ok(result.error)
  assert.equal(result.text, 'partial')
})

test('a transport error leaves already decoded pieces visible', async () => {
  let sent = false
  const response = new Response(
    new ReadableStream({
      pull(controller) {
        if (sent) return controller.error(new Error('connection reset'))
        controller.enqueue(new TextEncoder().encode(event({ choices: [{ delta: { content: 'partial' } }] })))
        sent = true
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
  const { result } = await decode('chat', response)
  assert.equal(result.status, 'interrupted')
  assert.equal(result.text, 'partial')
  assert.match(result.error!, /connection reset/)
})

test('raw event limit includes the truncation marker and decoding continues after 4 MiB', async () => {
  const body =
    `: ${'你'.repeat(1_400_000)}\n\n` + event({ choices: [{ delta: { content: 'OK' } }] }) + 'data: [DONE]\n\n'
  const { result, events } = await decode('chat', stream(body, 'text/event-stream', 32768))
  assert.equal(result.status, 'success')
  assert.equal(result.text, 'OK')
  const raw = events
    .filter((e) => e.type === 'raw')
    .map((e) => e.value)
    .join('')
  assert.ok(Buffer.byteLength(raw) <= 4 * 1024 * 1024)
  assert.match(raw, /截断|truncated/i)
  assert.ok(!raw.includes('�'))
})

test('a stream of exactly 4 MiB keeps its complete unmodified raw events', async () => {
  const prefix = event({ choices: [{ delta: { content: 'OK' } }] })
  const suffix = '\n\ndata: [DONE]\n\n'
  const body = `${prefix}:${' '.repeat(4 * 1024 * 1024 - prefix.length - suffix.length - 1)}${suffix}`
  const { result, events } = await decode('chat', stream(body, 'text/event-stream', 65536))
  assert.equal(result.status, 'success')
  const raw = events
    .filter((e) => e.type === 'raw')
    .map((e) => e.value)
    .join('')
  assert.ok(raw === body, 'the event log was truncated before exceeding the byte limit')
})

test('UTF-8 text and reasoning share an 8 MiB limit and stop upstream on overflow', async () => {
  const reason = '想'.repeat(2_796_202)
  let cancelled = false
  let sent = false
  const response = new Response(
    new ReadableStream(
      {
        pull(controller) {
          if (sent) return controller.close()
          sent = true
          controller.enqueue(
            new TextEncoder().encode(
              event({ choices: [{ delta: { reasoning_content: reason } }] }) +
                event({ choices: [{ delta: { content: '好' } }] }) +
                'data: [DONE]\n\n',
            ),
          )
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 },
    ),
    { headers: { 'content-type': 'text/event-stream' } },
  )
  const { result } = await decode('chat', response)
  assert.equal(result.status, 'failed')
  assert.match(result.error!, /8 MiB/)
  assert.ok(cancelled)
  assert.equal(result.reasoning.length, reason.length)
  assert.equal(result.text, '')
})
