import type { Decoded, Dict, Piece, Protocol } from '../shared/types.ts'
import { chat } from './decode/chat.ts'
import { DecodeError, formatOf, frames, rawEvents } from './decode/frames.ts'
import { messages } from './decode/messages.ts'
import { responses } from './decode/responses.ts'
import { failure, State, text } from './decode/state.ts'

function parse(data: string, event?: string): Dict {
  let body: unknown
  try {
    body = JSON.parse(data)
  } catch {
    if (event === 'error') throw failure(data)
    throw new DecodeError('响应不是有效 JSON / Invalid JSON response')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DecodeError('响应缺少对象 / Expected a JSON object')
  }
  return body
}

export async function decodeResponse(
  response: Response,
  protocol: Protocol,
  emit: (event: Piece) => void,
  incremental = true,
): Promise<Decoded> {
  const format = formatOf(response)
  const state = new State(protocol, format !== 'json', emit)
  const result = state.result
  const requestId = response.headers.get('x-request-id') ?? response.headers.get('request-id')
  if (requestId) result.requestId = requestId
  const log = rawEvents(emit)
  const accept =
    protocol === 'messages'
      ? messages(state)
      : protocol === 'responses'
        ? responses(state)
        : (frame: Dict) => chat(state, frame, incremental)

  try {
    for await (const frame of frames(response, format)) {
      if (result.streamed) log.push(frame.raw)
      else result.raw = frame.raw
      const data = frame.data.trim()
      if (frame.event === 'error' && !data) throw new DecodeError('上游错误事件 / Upstream error event')
      if (result.streamed && (!data || frame.event === 'ping' || data === 'ping')) continue
      if (result.streamed && data === '[DONE]') {
        if (protocol === 'chat' || protocol === 'dashscope') state.ended = true
        break
      }
      const body = parse(data, frame.event)
      state.metadata(body)
      const event = text(body.type) || frame.event || ''
      if (event === 'error' || frame.event === 'error') throw failure(body)
      accept(body, event)
      // Only these protocols carry explicit terminal objects with final usage.
      if (state.ended && (protocol === 'responses' || protocol === 'messages')) break
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    result.status =
      name === 'AbortError'
        ? 'cancelled'
        : name === 'TimeoutError'
          ? 'timeout'
          : error instanceof DecodeError
            ? 'failed'
            : 'interrupted'
    result.error = error instanceof Error ? error.message : String(error)
  } finally {
    log.flush()
  }
  return state.complete()
}
