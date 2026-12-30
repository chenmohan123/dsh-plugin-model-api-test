import type { Draft } from '../shared/types.ts'

export function parseNumeric(text: string): number | undefined {
  text = text.trim()
  if (!text) return undefined
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN
  const value = Number(text)
  return Number.isFinite(value) ? value : NaN
}

export type Shape = 'headers' | 'extra' | 'stop' | 'schema' | 'tools' | 'raw'

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function rawStream(d: Draft, body: unknown) {
  if (d.protocol === 'dashscope') return d.params.stream
  return object(body) && typeof body.stream === 'boolean' ? body.stream : undefined
}

export function validShape(shape: Shape, value: unknown) {
  if (shape === 'stop') return Array.isArray(value) && value.every((s) => typeof s === 'string' && s.length > 0)
  if (shape === 'tools') return Array.isArray(value) && value.every(object)
  if (!object(value)) return false
  if (shape !== 'headers') return true
  return Object.entries(value).every(
    ([name, v]) => /^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) && typeof v === 'string' && !/[\r\n\0]/.test(v),
  )
}

export function parameterIssue({ protocol, params: p, provider, model }: Draft) {
  if (provider) return
  if (typeof p.includeUsage === 'boolean' && (!p.stream || protocol !== 'chat')) return 'usage'
  if (protocol === 'responses' && p.topK !== undefined) return 'topK'
  if (protocol === 'responses' && p.stop !== undefined) return 'stop'
  if (protocol === 'responses' || protocol === 'messages') {
    if (p.seed !== undefined) return 'seed'
    if (
      p.presencePenalty !== undefined ||
      p.frequencyPenalty !== undefined ||
      p.repetitionPenalty !== undefined
    )
      return 'penalty'
  }
  const effort = p.effort?.trim()
  // The switch only toggles enable_thinking; effort (including none) is depth and independent of it.
  if (p.thinking === 'off' && p.budget !== undefined) return 'off'
  if (protocol === 'messages') {
    if (p.format === 'json_object') return 'format'
    if (p.budget !== undefined) {
      if (effort || p.thinkingFormat === 'adaptive') return 'adaptive'
      if (p.budget < 1024 || p.budget >= (p.maxTokens ?? 1024)) return 'limit'
    } else if (p.thinkingFormat === 'budget' && p.thinking !== 'off') return 'missing'
    if (p.thinking === 'on' && effort === 'none') return 'on'
  } else if (p.budget !== undefined) {
    if (protocol === 'responses' || (protocol === 'chat' && p.thinkingFormat !== 'qwen')) return 'budget'
    if (effort && /^qwen3\.8-/i.test(model)) return 'qwen'
  }
}
