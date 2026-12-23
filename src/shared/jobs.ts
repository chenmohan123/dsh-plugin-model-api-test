import { defaults } from './defaults.ts'
import { containsCredential, sensitive } from './credentials.ts'
import type { Draft, Library, Outcome, Piece, SavedConnection, Usage, WireRequest } from './types.ts'

export function connectionDraft(current: Draft, lib: Library, connection?: SavedConnection): Draft {
  const { user, system, userMode, systemMode, images } = current
  const { id, name, hasKey, recordVersion, ...settings }: Partial<SavedConnection> = connection ?? {}
  return {
    ...defaults(),
    ...settings,
    key: '',
    connectionId: id,
    connectionVersion: recordVersion,
    revision: lib.revision,
    stored: !!hasKey,
    user,
    system,
    userMode,
    systemMode,
    images,
  }
}

export function savedDraft(current: Draft, lib: Library, id: string): Draft {
  const model = lib.models.find((m) => m.id === id)
  if (!model) throw new Error('模型已删除 / Model removed')
  const connection = lib.connections.find((c) => c.id === model.connectionId)
  if (!connection && !model.provider) throw new Error('连接已删除 / Connection removed')
  return {
    ...connectionDraft(current, lib, connection),
    model: model.model,
    params: { ...model.params },
    provider: model.provider,
    modelId: id,
    modelVersion: model.recordVersion,
    visionHint: model.info?.vision,
  }
}

export async function schedule<T>(
  items: T[],
  concurrency: number,
  interval: number,
  signal: AbortSignal,
  task: (item: T) => Promise<void>,
) {
  let cursor = 0,
    next = 0
  async function worker() {
    while (!signal.aborted && cursor < items.length) {
      const item = items[cursor++]
      const start = Math.max(next, Date.now())
      next = start + interval
      if (start > Date.now())
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', done)
            resolve()
          }
          const timer = setTimeout(done, start - Date.now())
          signal.addEventListener('abort', done, { once: true })
        })
      if (!signal.aborted) await task(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, concurrency)) }, worker))
}

export function stats(rows: Outcome[]) {
  const ok = rows.filter((x) => x.status === 'success')
  const times = ok.map((x) => x.duration).sort((a, b) => a - b)
  const p = (q: number) => times[Math.ceil(q * times.length) - 1]
  const cancelled = rows.filter((x) => x.status === 'cancelled').length
  // Usage can arrive even on failed or stopped requests. Count each field independently.
  const usage: Usage = {},
    reported: Usage = {}
  for (const row of rows) {
    for (const key of ['input', 'output', 'cached', 'cacheWrite', 'reasoning', 'total'] as const) {
      const value = row.usage[key]
      if (value == null || !Number.isSafeInteger(value) || value < 0) continue
      usage[key] = (usage[key] ?? 0) + value
      reported[key] = (reported[key] ?? 0) + 1
    }
  }
  return {
    success: ok.length,
    completed: rows.length - cancelled,
    cancelled,
    matches: ok.filter((x) => x.text.trim() === 'OK').length,
    mean: ok.length ? times.reduce((a, b) => a + b, 0) / ok.length : undefined,
    p50: p(0.5),
    p95: p(0.95),
    tokens: usage.total,
    usage,
    coverage: { samples: rows.length, reported },
  }
}

export function updateRun<T extends { id: string }>(rows: T[], id: string, patch: Partial<T>) {
  return rows.map((r) => (r.id === id ? { ...r, ...patch } : r))
}

export function appendPiece<T extends { text: string; reasoning: string; events: string }>(
  row: T,
  piece: Piece,
): T {
  const k = piece.type === 'raw' ? 'events' : piece.type
  return { ...row, [k]: piece.replace ? piece.value : row[k] + piece.value }
}

const privateField =
  /(?:api[_-]?key|authorization|secret|password|cookie|token$|^key$|signature|credential|private[_-]?key)/i
const knownHeader = /^(?:content-type|accept|anthropic-version|x-dashscope-sse|user-agent)$/i
export function maskUrl(value: string, secrets: string[] = []) {
  try {
    const url = new URL(value)
    url.username = ''
    url.password = ''
    url.hash = ''
    let hideNext = false
    url.pathname = url.pathname
      .split('/')
      .map((part) => {
        if (!part) return part
        let text: string
        try {
          text = decodeURIComponent(part)
        } catch {
          return 'REDACTED'
        }
        const hidden =
          hideNext ||
          containsCredential(text) ||
          secrets.some((s) => text === s || (s.length >= 5 && text.includes(s)))
        // A redacted value can itself end in "secret". Only a field name masks the following segment.
        hideNext = !hidden && /^[\w-]+$/.test(text) && sensitive(text)
        return hidden ? 'REDACTED' : part
      })
      .join('/')
    for (const key of [...url.searchParams.keys()])
      if (!/^api-version$/i.test(key)) url.searchParams.set(key, 'REDACTED')
    return url.toString()
  } catch {
    return ''
  }
}
export function redact(request: WireRequest): WireRequest {
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([key, value]) => [
      key,
      knownHeader.test(key)
        ? value
        : /^authorization$/i.test(key) && /^Bearer /i.test(value)
          ? 'Bearer <API_KEY>'
          : '<REDACTED>',
    ]),
  )
  const secrets = Object.entries(request.headers)
    .filter(([k]) => !knownHeader.test(k))
    .map(([, v]) => v.replace(/^(?:bearer|basic)\s+/i, '').trim())
    .filter((v) => v.length >= 5 && !v.startsWith('<'))
  const body = JSON.parse(
    JSON.stringify(request.body, (key, v) =>
      privateField.test(key)
        ? '<REDACTED>'
        : typeof v === 'string' && !v.startsWith('data:image/')
          ? secrets.reduce((text, s) => text.replaceAll(s, '<REDACTED>'), v)
          : v,
    ),
  )
  return { url: maskUrl(request.url, secrets), headers, body }
}
export function curl(request: WireRequest) {
  const { url, headers, body } = redact(request)
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
  return [
    `curl -N -X POST ${quote(url)}`,
    ...Object.entries(headers).map(([k, v]) => `-H ${quote(k + ': ' + v)}`),
    `--data-binary ${quote(JSON.stringify(body))}`,
  ].join(' \\\n  ')
}

export function explain(status: number | undefined, en: boolean) {
  const hints: Record<number, [string, string]> = {
    400: ['检查模型、参数名、取值和输入格式。', 'Check the model, field names, values and input format.'],
    401: ['检查密钥和认证方式。', 'Check the key and authentication method.'],
    403: ['检查模型权限和业务空间。', 'Check model permissions and workspace.'],
    404: [
      '检查完整地址、重复的版本路径和模型名。',
      'Check the endpoint, duplicated version paths and model ID.',
    ],
    413: ['减少图片数量或输入大小。', 'Reduce the number or size of images and prompt.'],
    429: ['检查额度和请求频率。', 'Check quota and rate limits.'],
    500: [
      '服务端出现异常，请联系提供商或稍后手动重试。',
      'Upstream server error. Check with the provider or retry later.',
    ],
  }
  return status ? hints[status >= 500 ? 500 : status]?.[en ? 1 : 0] : undefined
}
