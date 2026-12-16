import type { Draft, Protocol } from '../../shared/types.ts'

const operations = {
  chat: '/chat/completions',
  responses: '/responses',
  messages: '/messages',
  text: '/services/aigc/text-generation/generation',
  multimodal: '/services/aigc/multimodal-generation/generation',
}
type Operation = keyof typeof operations

function operation(path: string): Operation | undefined {
  return (Object.keys(operations) as Operation[]).find((name) => path.endsWith(operations[name]))
}

function protocolOf(op?: Operation): Protocol | undefined {
  return op === 'text' || op === 'multimodal' ? 'dashscope' : op
}

function parseUrl(value: string): URL {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('请填写完整的 HTTP(S) 地址')
  }
  if (!['http:', 'https:'].includes(url.protocol) || !/^https?:\/\//i.test(value.trim())) {
    throw new Error('仅支持 HTTP(S) 地址')
  }
  if (url.username || url.password) throw new Error('地址中不能包含用户名或密码')
  if (url.hash) throw new Error('请移除地址中的 # 片段')
  for (const key of url.searchParams.keys()) {
    const field = key.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (
      /(?:key|token|auth)$|apikey|secret|passw|signature|authorization|credential|session|conversation|previousresponse|^(sig|pwd)$/.test(
        field,
      )
    ) {
      throw new Error('地址中不能包含凭据或会话参数，请使用密钥或请求头设置')
    }
  }
  return url
}

export function inferProtocol(value: string): Protocol | undefined {
  try {
    return protocolOf(operation(parseUrl(value).pathname.replace(/\/+$/, '')))
  } catch {
    return undefined
  } // The address editor can be incomplete while typing.
}

function endpoint(d: Draft) {
  const url = parseUrl(d.url)
  const path = url.pathname.replace(/\/+$/, '')
  const op = operation(path)
  if (op && protocolOf(op) !== d.protocol) throw new Error('完整地址与所选协议不一致，请检查协议或地址')
  let root = path || (d.protocol === 'dashscope' ? '/api/v1' : '/v1')
  if (op) {
    while (root.endsWith(operations[op])) root = root.slice(0, -operations[op].length)
  } else if (d.protocol === 'dashscope') {
    root = root.replace(/\/services(?:\/aigc)?$/, '')
  } else if (d.protocol === 'messages' && root.endsWith('/apps/anthropic')) {
    root += '/v1'
  }
  root = root.replace(/(?:\/v1){2,}$/, '/v1')
  return { url, root, op }
}

export function modelsUrl(d: Draft): string {
  if (d.listUrl?.trim()) return parseUrl(d.listUrl).href
  const { url, root } = endpoint(d)
  url.pathname = `${root}/models`
  return url.href
}

export function generationEndpoint(d: Draft, hasImages: boolean) {
  const { url, root, op } = endpoint(d)
  let mode: Operation = 'text'
  if (d.protocol === 'dashscope') {
    const explicit = d.dashMode === 'auto' ? undefined : d.dashMode
    if (op && explicit && op !== explicit) throw new Error('请核对文本或多模态模式与完整调用地址')
    const model = d.model.trim()
    const textOnly = /^qwen3\.7-max(?:-2026-05-20)?$/i.test(model)
    const multimodal =
      hasImages || (d.visionHint ?? (!textOnly && /^qwen(?:[\d.]*-(?:vl|omni)|3\.[5678]-)/i.test(model)))
    mode = op ?? explicit ?? (multimodal ? 'multimodal' : 'text')
    if (hasImages && mode === 'text') throw new Error('含图片的请求需要 DashScope 多模态端点')
  } else {
    mode = d.protocol
  }
  if (!d.exact) url.pathname = root + operations[mode]
  return { url: url.href, multimodal: mode === 'multimodal' }
}

function headers(d: Draft, generation: boolean): Record<string, string> {
  const result = new Map<string, [string, string]>()
  function set(name: string, value: string) {
    if (
      !/^[!#$%&'*+.^_`|~\w-]+$/.test(name) ||
      typeof value !== 'string' ||
      /[^\t\x20-\x7e\x80-\xff]/.test(value)
    ) {
      throw new Error('请求头名称或值无效，请检查字符和换行')
    }
    const lower = name.toLowerCase()
    if (['host', 'content-length', 'transfer-encoding', 'connection', 'upgrade', '__proto__'].includes(lower)) {
      throw new Error('请移除由 HTTP 客户端管理的请求头')
    }
    if (!value.trim() && /authorization|api-key/i.test(name)) result.delete(lower)
    else result.set(lower, [name, value.trim()])
  }

  if (generation) set('Content-Type', 'application/json')
  const messages = d.protocol === 'messages'
  if (messages) set('anthropic-version', d.version?.trim() || '2023-06-01')
  if (d.key.trim() && d.auth !== 'none') {
    const apiKey = d.auth === 'x-api-key' || (messages && (!d.auth || d.auth === 'auto'))
    if (apiKey) set('x-api-key', d.key)
    else set('Authorization', `Bearer ${d.key.trim()}`)
  }
  if (generation && d.protocol === 'dashscope' && d.params.stream) set('X-DashScope-SSE', 'enable')
  for (const [name, value] of Object.entries(d.headers)) {
    if (name.toLowerCase() === 'x-dashscope-sse' && d.protocol === 'dashscope') {
      if (!generation) continue
      if (!d.params.stream || value !== 'enable') throw new Error('请通过流式开关设置 X-DashScope-SSE')
    }
    set(name, value)
  }
  return Object.fromEntries(result.values())
}

/** Model discovery never inherits credentials or custom headers across origins. */
export function buildHeaders(d: Draft): Record<string, string> {
  if (d.listUrl?.trim() && parseUrl(d.listUrl).origin !== parseUrl(d.url).origin) return {}
  return headers(d, false)
}

export function generationHeaders(d: Draft): Record<string, string> {
  return headers(d, true)
}
