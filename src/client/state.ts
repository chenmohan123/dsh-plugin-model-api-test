import type {
  Draft,
  Library,
  ModelInfo,
  Outcome,
  Params,
  Probe,
  Prompt,
  Protocol,
  Translate,
} from '../shared/types.ts'
import { privateHeader } from '../shared/credentials.ts'
import { defaults } from '../shared/defaults.ts'
import { maskUrl, savedDraft } from '../shared/jobs.ts'
import { buildRequest } from '../protocols/request.ts'

export const protocols: Record<Protocol, string> = {
  chat: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
  messages: 'Anthropic Messages',
  dashscope: 'DashScope API',
}
export const labels = (t: Translate): Record<Probe, string> => ({
  connect: t('连通性', 'Connectivity'),
  vision: t('图片理解', 'Vision'),
  structured: t('结构化输出', 'Structured output'),
  tools: t('工具声明', 'Tool calls'),
  thinking: t('思考', 'Reasoning'),
})
export const empty: Library = { revision: 0, connections: [], models: [], templates: [] }
export type TestMode = 'quick' | 'compare' | 'batch'
export interface Row {
  id: string
  target: string
  label: string
  address: string
  text: string
  reasoning: string
  events: string
  start?: number
  outcome?: Outcome
  probe?: Probe
  expectOK: boolean
  managed: boolean
  skipped?: boolean
}
export function edit(d: Draft, patch: Partial<Draft>): Draft {
  const changed = (key: keyof Draft) => key in patch && patch[key] !== d[key]
  const targetChanged =
    changed('url') || changed('protocol') || changed('listUrl') || changed('exact') || changed('provider')
  const authChanged = targetChanged || changed('auth') || changed('dashMode') || changed('version')
  return {
    ...d,
    ...patch,
    ...(authChanged ? { stored: false, key: '', headers: {}, raw: undefined } : {}),
    ...(changed('model') ? { modelId: undefined, raw: undefined } : {}),
    ...(targetChanged || changed('model') ? { visionHint: patch.visionHint } : {}),
    ...(changed('url') ? { listUrl: undefined } : {}),
  }
}
export function validateBatch(targets: number, n: number, concurrency: number, interval: number) {
  if (
    ![targets, n, concurrency, interval].every(Number.isSafeInteger) ||
    targets < 1 ||
    n < 1 ||
    targets * n > 100 ||
    concurrency < 1 ||
    concurrency > 4 ||
    interval < 0 ||
    interval > 60000
  )
    throw Error('每轮 1–100 次，并发 1–4，间隔 0–60000 ms / Check count, concurrency and interval')
}
export function destination(d: Draft) {
  return d.provider ? `DSH · ${d.provider}` : maskUrl(d.url)
}
export function managed(d: Draft, info: ModelInfo): Draft {
  return {
    ...defaults(),
    model: info.id,
    provider: info.provider,
    user: d.user,
    system: d.system,
    images: d.images,
    userMode: d.userMode,
    systemMode: d.systemMode,
  }
}
export function resolveTarget(id: string, current: Draft, lib: Library, catalog: ModelInfo[]) {
  if (id === 'current') return current
  if (id.startsWith('dsh:')) {
    const info = catalog.find((x) => dshId(x) === id)
    if (!info) throw Error('DSH 模型不可用 / Missing DSH model')
    return managed(current, info)
  }
  return savedDraft(current, lib, id)
}
export function dshId(m: ModelInfo) {
  return `dsh:${JSON.stringify([m.provider, m.id])}`
}
export function configDraft(d: Draft, remember: boolean): Draft {
  const headers = remember
    ? d.headers
    : Object.fromEntries(Object.entries(d.headers).filter(([k, v]) => !privateHeader(k, v, d.key.trim())))
  return { ...d, headers, images: [], system: '', user: '', raw: undefined, key: remember ? d.key : '' }
}
export function toggleStream(params: Params, stream: boolean): Params {
  const next = { ...params, stream }
  if (!stream) delete next.includeUsage
  return next
}
export function promptOnly(d: Prompt) {
  const { system, user, systemMode, userMode } = d
  return { system, user, systemMode, userMode }
}
export function validatePrompt(d: Draft) {
  if (!d.model.trim()) throw Error('请填写模型名 / Enter a model ID')
  if (!d.provider && !d.url.trim()) throw Error('请填写接口地址 / Enter an API URL')
  if (d.raw === undefined) {
    if (!d.user.trim() && !d.images.length)
      throw Error('请填写用户提示词或添加图片 / Enter a prompt or add images')
    for (const key of ['user', 'system'] as const)
      if (d[`${key}Mode`] === 'json' && d[key].trim()) JSON.parse(d[key])
  }
  if (d.provider && (d.images.length || d.raw !== undefined || !d.params.stream))
    throw Error('当前输入需要使用直连 / Use direct API for this input')
  if (!Number.isFinite(d.timeout) || d.timeout < 1 || d.timeout > 3600)
    throw Error('超时范围 1–3600 s / Timeout must be 1–3600 s')
}

export function rawChanged(d: Draft) {
  if (d.raw === undefined) return false
  try {
    return d.raw !== JSON.stringify(buildRequest({ ...d, raw: undefined }).body, null, 2)
  } catch {
    return true
  }
}

export function overrides(d: Draft): string[] {
  if (!d.params.extra || d.raw !== undefined || d.provider) return []
  const keys: string[] = []
  const compare = (base: Record<string, unknown>, patch: Record<string, unknown>, prefix = '') => {
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(base, key)) continue
      const other = base[key]
      if (
        value &&
        other &&
        typeof value === 'object' &&
        typeof other === 'object' &&
        !Array.isArray(value) &&
        !Array.isArray(other)
      ) {
        compare(other as Record<string, unknown>, value as Record<string, unknown>, prefix + key + '.')
      } else if (JSON.stringify(value) !== JSON.stringify(other)) keys.push(prefix + key)
    }
  }
  const base = buildRequest({ ...d, params: { ...d.params, extra: undefined } })
  compare(base.body, d.params.extra)
  return keys
}
