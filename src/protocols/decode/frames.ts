import type { Piece } from '../../shared/types.ts'

export class DecodeError extends Error {}

export type Format = 'json' | 'sse' | 'ndjson'
export interface Frame {
  raw: string
  data: string
  event?: string
}

export function formatOf(response: Response): Format {
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (mime === 'text/event-stream') return 'sse'
  if (mime && /\/(?:x-)?(?:ndjson|jsonl|json-lines|stream\+json)$/.test(mime)) return 'ndjson'
  return 'json'
}

// Bound a single unfinished record independently of the raw-event display budget.
// An 8 MiB decoded answer can occupy much more space as JSON \uXXXX escapes.
const maxRecordBytes = 64 * 1024 * 1024
const maxRawBytes = 4 * 1024 * 1024
const marker = '\n[原始事件已截断 / Raw events truncated at 4 MiB]\n'

export function rawEvents(emit: (event: Piece) => void) {
  const markerBytes = Buffer.byteLength(marker)
  const pending: string[] = []
  let room = maxRawBytes
  let held = 0
  return {
    push(raw: string) {
      if (room < 0 || !raw) return
      const bytes = Buffer.byteLength(raw)
      if (bytes + held > room) {
        const source = pending[0] ?? raw
        const { read } = new TextEncoder().encodeInto(source, new Uint8Array(room - markerBytes))
        emit({ type: 'raw', value: source.slice(0, read) + marker })
        pending.length = 0
        room = -1
      } else if (bytes + held > room - markerBytes) {
        // Delay only records overlapping the marker's reserved space until EOF.
        pending.push(raw)
        held += bytes
      } else {
        emit({ type: 'raw', value: raw })
        room -= bytes
      }
    },
    flush() {
      for (const value of pending) emit({ type: 'raw', value })
    },
  }
}

async function* chunks(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let ended = false
  try {
    while (!ended) {
      const { done, value } = await reader.read()
      ended = done
      let text: string
      try {
        text = decoder.decode(value, { stream: !done })
      } catch {
        throw new DecodeError('响应包含无效或不完整的 UTF-8 / Invalid or incomplete UTF-8')
      }
      if (text) yield text
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function sse(raw: string): Frame {
  let event: string | undefined
  const data: string[] = []
  for (const line of raw.split(/\r\n|\r|\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5))
    else if (line === 'data') data.push('')
  }
  return { raw, data: data.join('\n'), event }
}

export async function* frames(response: Response, format: Format): AsyncGenerator<Frame> {
  let raw = ''
  let bytes = 0
  let lineStart = 0
  let pendingCR = false
  function append(text: string) {
    bytes += Buffer.byteLength(text)
    if (bytes > maxRecordBytes) throw new DecodeError('单条响应记录超过 64 MiB / Record exceeds 64 MiB')
    raw += text
  }
  function flush(): Frame {
    const frame = format === 'sse' ? sse(raw) : { raw, data: raw }
    raw = ''
    lineStart = bytes = 0
    return frame
  }
  for await (let text of chunks(response)) {
    if (format === 'json') {
      append(text)
      continue
    }
    // Keep exact wire separators for the event viewer, even across split CRLFs.
    if (pendingCR) text = '\r' + text
    pendingCR = text.endsWith('\r')
    if (pendingCR) text = text.slice(0, -1)
    const newline = /\r\n|\r|\n/g
    let from = 0
    for (let match; (match = newline.exec(text)); from = newline.lastIndex) {
      const blank = lineStart === raw.length && match.index === from
      append(text.slice(from, newline.lastIndex))
      lineStart = raw.length
      if (blank || format === 'ndjson') yield flush()
    }
    append(text.slice(from))
  }
  if (pendingCR) append('\r')
  if (raw || format === 'json') yield flush()
}
