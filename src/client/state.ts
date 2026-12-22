import type {
  Dict,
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
import { privateHeader, sensitive } from '../shared/credentials.ts'
import { defaults } from '../shared/defaults.ts'
import { promptIssue } from '../editor/json.ts'
import { maskUrl, savedDraft } from '../shared/jobs.ts'
import { buildRequest } from '../protocols/request.ts'
import { isObject } from '../protocols/encode/input.ts'
import { omitDefaultTemperature } from '../protocols/encode/params.ts'
import type { Reading, StreamView } from './reasoning.ts'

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
export function canFocusDefault(
  touched: boolean,
  active: EventTarget | null,
  url: EventTarget,
  modal: boolean,
) {
  return !touched && !modal && (!active || active === url)
}
export function sendShortcut(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'>,
  modal: boolean,
) {
  return (
    !modal &&
    !event.isComposing &&
    !event.repeat &&
    !event.defaultPrevented &&
    (event.ctrlKey || event.metaKey) &&
    event.key === 'Enter'
  )
}
export interface Row extends StreamView {
  id: string
  target: string
  label: string
  modelName?: string
  address: string
  reading?: Reading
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
    ...(changed('model') ? { modelId: undefined, modelVersion: undefined, raw: undefined } : {}),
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
export function requestSummary(d: Draft, label = d.model): { label: string; address: string; params: Dict } {
  const secrets = [
    d.key.trim(),
    ...Object.values(d.headers).map((v) => v.replace(/^(?:bearer|basic)\s+/i, '').trim()),
  ].filter(Boolean)
  const clean = (value: string) => {
    if (value === d.user || value === d.system || /data:image\//i.test(value) || privateHeader('', value))
      return '<REDACTED>'
    let text = /^https?:\/\//i.test(value) ? maskUrl(value) : value
    for (const secret of secrets) {
      if (text === secret) return '<REDACTED>'
      if (secret.length >= 5) text = text.replaceAll(secret, '<REDACTED>')
    }
    return text
  }
  let address: string, fields: Dict
  if (d.provider) {
    const { effort, temperature, maxTokens } = d.params
    address = destination(d)
    fields = { model: d.model, reasoningEffort: effort, maxTokens }
    if (!omitDefaultTemperature(d)) fields.temperature = temperature
  } else {
    const { url, body } = buildRequest(d)
    address = url
    // Strip all protocol input containers before copying or serializing any image bytes.
    const { messages, system, instructions, input, ...params } = body
    fields = params
  }
  const params = JSON.parse(
    JSON.stringify(fields, (key, value) => {
      if (/^(messages?|system|instructions|input|prompt|content|images?|image_url|data|headers)$/i.test(key))
        return undefined
      if (sensitive(key)) return '<REDACTED>'
      return typeof value === 'string' ? clean(value) : value
    }),
  )
  return { label: clean(label), address: clean(address), params }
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
function sharedParams({ protocol, params: target }: Draft, shared: Params): Params {
  if (
    protocol === 'dashscope' &&
    target.extra &&
    'parameters' in target.extra &&
    !isObject(target.extra.parameters)
  )
    throw Error('parameters 必须是 JSON 对象 / Expected a JSON object for parameters')
  const params = { ...target, temperature: shared.temperature, temperatureExplicit: shared.temperatureExplicit }
  const remove = new Set(['temperature'])
  if (shared.maxTokens !== undefined) {
    params.maxTokens = shared.maxTokens
    for (const key of ['max_tokens', 'max_completion_tokens', 'max_output_tokens']) remove.add(key)
    const custom = target.maxField?.trim()
    if (custom && custom !== 'auto') remove.add(custom)
  }
  // Only traverse request parameter containers. Schema properties, tool declarations and metadata are data.
  function clean(extra: Dict): Dict {
    const copy = { ...extra }
    for (const [key, value] of Object.entries(extra)) {
      if (remove.has(key)) delete copy[key]
      else if (/^(parameters|extra[_-]?body)$/i.test(key) && isObject(value)) copy[key] = clean(value)
    }
    return copy
  }
  if (isObject(target.extra)) params.extra = clean(target.extra)
  return params
}

export function resolveTarget(id: string, current: Draft, lib: Library, catalog: ModelInfo[], share = false) {
  let target = current
  if (id.startsWith('dsh:')) {
    const info = catalog.find((x) => dshId(x) === id)
    if (!info) throw Error('DSH 模型不可用 / Missing DSH model')
    target = managed(current, info)
  } else if (id !== 'current') target = savedDraft(current, lib, id)
  return share ? { ...target, params: sharedParams(target, current.params) } : target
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
export function refreshDraft(old: Draft, next: Library, en: boolean): Draft {
  if (!old.connectionId && !old.modelId) return old
  const c = next.connections.find((x) => x.id === old.connectionId)
  const m = next.models.find((x) => x.id === old.modelId)
  // A local URL edit does not change the stored record. An unrelated template save must not undo it.
  if (
    (old.connectionId && !c) ||
    (old.modelId && !m) ||
    old.connectionVersion !== c?.recordVersion ||
    old.modelVersion !== m?.recordVersion ||
    (c && c.url !== old.url && (!old.connectionVersion || old.stored)) ||
    (m && (m.provider !== old.provider || m.connectionId !== old.connectionId || m.model !== old.model))
  )
    return { ...defaults(en), ...promptOnly(old), images: old.images }
  return { ...old, revision: next.revision, stored: old.stored && !!c?.hasKey }
}
export function validatePrompt(d: Draft, t: Translate = (zh, en) => `${zh} / ${en}`) {
  if (!d.model.trim()) throw Error('请填写模型名 / Enter a model ID')
  if (!d.provider && !d.url.trim()) throw Error('请填写接口地址 / Enter an API URL')
  if (d.raw === undefined) {
    if (!d.user.trim() && !d.images.length)
      throw Error('请填写用户提示词或添加图片 / Enter a prompt or add images')
    const issue = promptIssue(d, t)
    if (issue) throw Error(issue.message)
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
