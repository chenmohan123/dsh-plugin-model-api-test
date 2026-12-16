import type { Decoded, Dict, Piece, Protocol, Usage } from '../../shared/types.ts'
import { DecodeError } from './frames.ts'

export function list(value: unknown): Dict[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function failure(error: Dict | string): DecodeError {
  if (typeof error === 'string') return new DecodeError(error)
  const detail = [error.code || error.type, error.message].filter(Boolean).join(' · ')
  return new DecodeError(detail || JSON.stringify(error))
}

export class State {
  readonly result: Decoded
  readonly tools = new Map<number, Dict>()
  readonly protocol: Protocol
  private readonly emit: (event: Piece) => void
  private readonly size = { text: 0, reasoning: 0 }
  private readonly counts: Usage = {}
  ended = false

  constructor(protocol: Protocol, streamed: boolean, emit: (event: Piece) => void) {
    this.protocol = protocol
    this.emit = emit
    this.result = { text: '', reasoning: '', status: 'success', usage: {}, streamed }
  }

  write(type: 'text' | 'reasoning', value: string, replace = false) {
    if (!value || (replace && this.result[type] === value)) return
    const bytes = (replace ? 0 : this.size[type]) + Buffer.byteLength(value)
    const other = type === 'text' ? 'reasoning' : 'text'
    if (bytes + this.size[other] > 8 * 1024 * 1024) {
      throw new DecodeError('正文和思考合计超过 8 MiB / Text and reasoning exceed 8 MiB')
    }
    this.size[type] = bytes
    this.result[type] = replace ? value : this.result[type] + value
    if (this.result.streamed) this.emit(replace ? { type, value, replace } : { type, value })
  }

  metadata(data: Dict) {
    if (text(data.model)) this.result.model = data.model
    if (text(data.request_id)) this.result.requestId = data.request_id
    else if (text(data.id)) this.result.requestId ??= data.id
    if (data.usage) this.usage(data.usage, false)
    if (data.usage_delta) this.usage(data.usage_delta, true)
    if (data.error) throw failure(data.error)
  }

  private usage(u: Dict, delta: boolean) {
    const update = (key: keyof Usage, value: unknown) => {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return
      const next = delta ? (this.counts[key] ?? 0) + value : value
      if ((key === 'input' || key === 'output') && next !== this.counts[key] && u.total_tokens == null) {
        delete this.counts.total
      }
      this.counts[key] = next
    }
    update('input', u.input_tokens ?? u.prompt_tokens)
    update('output', u.output_tokens ?? u.completion_tokens)
    update('total', u.total_tokens)
    update(
      'reasoning',
      u.output_tokens_details?.reasoning_tokens ??
        u.completion_tokens_details?.reasoning_tokens ??
        u.reasoning_tokens,
    )
    update(
      'cached',
      u.cache_read_input_tokens ??
        u.input_tokens_details?.cached_tokens ??
        u.prompt_tokens_details?.cached_tokens ??
        u.prompt_cache_hit_tokens ??
        u.cached_tokens,
    )
    update('cacheWrite', u.cache_creation_input_tokens ?? u.prompt_tokens_details?.cache_creation_input_tokens)
  }

  finish(reason: unknown) {
    if (typeof reason !== 'string' || !reason || reason === 'null') return
    this.result.finish = reason
    switch (reason) {
      case 'length':
      case 'max_tokens':
      case 'max_output_tokens':
      case 'model_context_window_exceeded':
      case 'incomplete':
        this.result.status = 'truncated'
        break
      case 'content_filter':
      case 'refusal':
      case 'refused':
      case 'safety':
        this.result.status = 'refused'
        break
      case 'in_progress':
      case 'queued':
        this.result.status = 'interrupted'
        this.result.error = '模型尚未完成响应 / Response is still pending'
        break
      case 'cancelled':
      case 'canceled':
        this.result.status = 'cancelled'
        break
      case 'failed':
      case 'error':
        throw new DecodeError(reason)
    }
  }

  complete(): Decoded {
    const r = this.result
    if (this.tools.size) r.tools = [...this.tools].sort(([a], [b]) => a - b).map(([, tool]) => tool)
    const usage = { ...this.counts }
    // Messages reports uncached input separately. Other protocols include cache hits.
    if (this.protocol === 'messages' && usage.input != null) {
      usage.input += (usage.cached ?? 0) + (usage.cacheWrite ?? 0)
    }
    if (usage.input != null && usage.output != null) usage.total ??= usage.input + usage.output
    r.usage = usage
    if (r.streamed && !this.ended && !r.error && r.status !== 'cancelled') {
      r.status = 'interrupted'
      r.error = '响应流提前结束 / Stream ended before completion'
    } else if (r.status === 'success' && !r.text.trim() && !r.reasoning.trim() && !r.tools?.length) {
      r.status = 'failed'
      r.error = '未收到有效输出 / No usable output received'
    }
    return r
  }
}
