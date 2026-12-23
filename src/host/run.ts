import type { Decoded, Dict, Draft, Outcome, Piece, WireRequest } from '../shared/types.ts'
import { redact } from '../shared/jobs.ts'
import { privateHeader } from '../shared/credentials.ts'
import { buildRequest } from '../protocols/request.ts'
import { omitDefaultTemperature } from '../protocols/encode/params.ts'
import { decodeResponse } from '../protocols/response.ts'

export function scrubber(d: Draft) {
  const values = [d.key.trim()]
  for (const [k, v] of Object.entries(d.headers)) {
    if (privateHeader(k, v, d.key.trim())) {
      values.push(v.trim(), v.replace(/^(bearer|basic)\s+/i, '').trim())
    }
  }
  const secrets = [...new Set(values.filter(Boolean))].sort((a, b) => b.length - a.length)
  // Short dummy keys are common for localhost. Match them as whole values only.
  const patterns = secrets.map((s) =>
    s.length >= 5 ? s : new RegExp(`(?<![\\w-])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'),
  )
  return (s: string) => patterns.reduce<string>((v, secret) => v.replaceAll(secret, '[redacted]'), s)
}

function safeFields<T>(value: T, clean: (s: string) => string): T {
  if (typeof value === 'string') return clean(value) as T
  if (Array.isArray(value)) return value.map((v) => safeFields(v, clean)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, safeFields(v, clean)])) as T
  return value
}

async function errorBody(response: Response) {
  if (!response.body) return ''
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let text = ''
  try {
    while (text.length < 65536) {
      const { value, done } = await reader.read()
      if (done) return text + decoder.decode()
      text += decoder.decode(value, { stream: true })
    }
    return text.slice(0, 65536) + '…'
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function responseHeaders(headers: Headers) {
  return Object.fromEntries(
    [...headers].map(([k, v]) => [
      k,
      /cookie|auth|token|secret|key|signature|location/i.test(k) ? '[redacted]' : v,
    ]),
  )
}

async function dshCall(ctx: Dict, d: Draft, signal: AbortSignal, emit: (p: Piece) => void): Promise<Decoded> {
  if (!ctx.llm) throw Error('DSH 模型服务不可用 / DSH model service unavailable')
  if (d.images.length || d.raw !== undefined || !d.params.stream)
    throw Error('图片、原始请求或非流式请使用直连 / Use direct API for images, raw JSON or non-streaming')
  if (!d.user.trim()) throw Error('请填写用户提示词 / Enter a prompt')
  const { effort, maxTokens, temperature } = d.params
  const request = {
    provider: d.provider,
    model: d.model,
    system: d.system || undefined,
    messages: [{ role: 'user', content: [{ type: 'text', text: d.user }] }],
    reasoningEffort: effort,
    maxTokens,
    temperature: omitDefaultTemperature(d) ? undefined : temperature,
    signal,
  }
  const result: Decoded = {
    status: 'interrupted',
    text: '',
    reasoning: '',
    usage: {},
    streamed: true,
    model: d.model,
  }
  let count = 0
  try {
    for await (const event of ctx.llm.stream(request)) {
      signal.throwIfAborted()
      if (event.type === 'text-delta' || event.type === 'reasoning-delta') {
        const type = event.type === 'text-delta' ? 'text' : 'reasoning'
        count += Buffer.byteLength(event.text)
        if (count > 8 * 1024 * 1024) throw Error('输出超过限制 / Response too large')
        result[type] += event.text
        emit({ type, value: event.text })
      } else if (event.type === 'usage') {
        const u = event.usage
        const input = u.inputTokens + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0)
        result.usage = {
          input,
          output: u.outputTokens,
          cached: u.cacheReadTokens,
          cacheWrite: u.cacheWriteTokens,
          reasoning: u.reasoningTokens,
          total: u.totalTokens ?? input + u.outputTokens,
        }
      } else if (event.type === 'block-end' && event.block?.type === 'tool-call') {
        ;(result.tools ??= []).push(event.block)
      } else if (event.type === 'finish') {
        const { kind, failure } = event.reason
        result.finish = kind
        result.status =
          kind === 'aborted'
            ? 'cancelled'
            : kind === 'error'
              ? 'failed'
              : kind === 'max-tokens'
                ? 'truncated'
                : 'success'
        result.error = failure?.message
        result.requestId = failure?.requestId
        break
      }
    }
  } catch (error) {
    // Keep usage received before the stream failed. The caller assigns cancellation/timeout status.
    const e = error as Error & { cause?: Error }
    result.status = count ? 'interrupted' : 'failed'
    result.error = [e.message, e.cause?.message].filter(Boolean).join(' · ')
  }
  return result
}

export async function run(
  ctx: Dict,
  d: Draft,
  signal: AbortSignal,
  emit: (event: Piece) => void,
): Promise<Outcome> {
  let start = performance.now(),
    first: number | undefined,
    answer: number | undefined
  let request: WireRequest | undefined, http: number | undefined, headers: Record<string, string> | undefined
  const clean = scrubber(d)
  const partial = { text: '', reasoning: '' }
  const observe = (event: Piece) => {
    if (signal.aborted) return
    if (event.type !== 'raw') {
      const elapsed = performance.now() - start
      if (event.value.trim()) {
        first ??= elapsed
        if (event.type === 'text') answer ??= elapsed
      }
      partial[event.type] = event.replace ? event.value : partial[event.type] + event.value
    }
    emit({ ...event, value: clean(event.value) })
  }
  let result: Decoded
  try {
    signal.throwIfAborted()
    if (d.provider) result = await dshCall(ctx, d, signal, observe)
    else {
      const wire = buildRequest(d)
      request = redact(wire)
      const body = JSON.stringify(wire.body)
      start = performance.now()
      const response = await fetch(wire.url, {
        method: 'POST',
        headers: wire.headers,
        body,
        signal,
        redirect: 'manual',
      })
      http = response.status
      headers = responseHeaders(response.headers)
      if (!response.ok) {
        const raw = await errorBody(response)
        let message = raw
        try {
          const obj = JSON.parse(raw)
          message = obj.error?.message ?? obj.message ?? raw
        } catch {
          /* upstream may respond with HTML */
        }
        result = {
          ...partial,
          raw,
          usage: {},
          status: 'failed',
          error: `HTTP ${http} · ${http >= 300 && http < 400 ? '未跟随重定向 / Redirect declined' : String(message || response.statusText)}`,
        }
      } else {
        const incremental =
          wire.body.parameters?.incremental_output ?? /^qwen3-(?:max|vl|\d+b)|^qw[qv]/i.test(d.model.trim())
        result = await decodeResponse(response, d.protocol, observe, incremental)
      }
      result.requestId ??= headers['x-request-id'] ?? headers['request-id'] ?? headers['x-dashscope-request-id']
    }
    if (result.status === 'success' && !result.text.trim() && !result.tools?.length) {
      result.status = 'failed'
      result.error = '未收到有效输出 / No usable output'
    }
  } catch (error) {
    const e = error as Error & { cause?: Error }
    result = {
      ...partial,
      usage: {},
      status: first === undefined ? 'failed' : 'interrupted',
      error: [e.message, e.cause?.message].filter(Boolean).join(' · '),
    }
  }
  const duration = performance.now() - start
  if (signal.aborted) {
    result.status = signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled'
    result.error = result.status === 'timeout' ? '请求超时 / Request timed out' : undefined
  }
  if (!result.streamed) {
    first = undefined
    answer = undefined
  }
  const speed =
    result.usage.output && first !== undefined && duration > first
      ? (result.usage.output * 1000) / (duration - first)
      : undefined
  return {
    ...safeFields(result, clean),
    status: result.status,
    http,
    headers: safeFields(headers, clean),
    request,
    first,
    answer,
    duration,
    speed,
  }
}
