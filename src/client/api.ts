import type { Draft, Outcome, Piece, Probe } from '../shared/types.ts'

async function post(path: string, body: unknown, signal?: AbortSignal) {
  const res = await fetch(`api/model-api-test/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
    redirect: 'error',
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw Error(data?.error ?? `DSH HTTP ${res.status}`)
  }
  return res
}
export async function api<T>(path: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  return (await post(path, body, signal)).json()
}
export async function frames(response: Response, id: string, onPiece: (p: Piece) => void): Promise<Outcome> {
  if (!response.body) throw Error('无响应 / No response')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '',
    seq = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) throw Error('响应意外终止 / Incomplete response')
      buffer += next.value
      let end: number
      while ((end = buffer.indexOf('\n')) !== -1) {
        const frame = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        if (frame.id !== id || frame.seq !== ++seq) throw Error('响应序号异常 / Invalid event sequence')
        if (frame.error) throw Error(frame.error)
        if (frame.outcome) return frame.outcome
        if (frame.piece) onPiece(frame.piece)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
export async function call(
  id: string,
  draft: Draft,
  probe: Probe | undefined,
  signal: AbortSignal,
  onPiece: (p: Piece) => void,
) {
  const res = await post('run', { id, draft, probe }, signal)
  return frames(res, id, onPiece)
}
export function download(data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'model-api-test.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
