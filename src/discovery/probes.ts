import type { Decoded, Dict, Draft, Probe, Protocol } from '../shared/types.ts'

// Original 128 × 128 RGB PNG. Its only shape is an 80 × 80 red square on white.
const image =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAA5UlEQVR42u3RAQ0A' +
  'AAgCQfqX1hi4eT8ScBlViwsAABAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQJcB' +
  'kl8DAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGgACAEAAAAgA' +
  'AAEAIAAABACAAAAQAAACAEAAAAgAAAG40gILbHpEtmWxqwAAAABJRU5ErkJggg=='

function schema() {
  return {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  }
}

function declaration(protocol: Protocol) {
  const fn = { name: 'probe_echo', description: 'Echo the supplied test flag.' }
  if (protocol === 'messages') return { ...fn, input_schema: schema() }
  if (protocol === 'responses') return { type: 'function', ...fn, parameters: schema() }
  return { type: 'function', function: { ...fn, parameters: schema() } }
}

export function makeProbe(d: Draft, probe: Probe): Draft {
  const next: Draft = {
    ...d,
    raw: undefined,
    system: '',
    user: '',
    systemMode: 'text',
    userMode: 'text',
    images: [],
    params: { stream: d.params.stream },
  }
  switch (probe) {
    case 'connect':
      next.user = 'Reply with OK only.'
      break
    case 'vision':
      next.user = 'Name the color and shape in the center of the image. Reply with just those two words.'
      next.images = [{ name: 'probe.png', data: image, size: 286, width: 128, height: 128 }]
      break
    case 'structured':
      next.user = 'Reply only with a JSON object containing a single boolean field ok set to true.'
      next.params.format = 'json_schema'
      next.params.schema = schema()
      break
    case 'tools':
      next.user = 'Call probe_echo once with ok set to true.'
      next.params.tools = [declaration(d.protocol)]
      break
    case 'thinking': {
      next.user = 'What is the smallest positive integer divisible by both 18 and 24? Give only the answer.'
      const { stream, thinkingFormat, effort, budget, maxTokens, maxField } = d.params
      next.params = { stream, thinking: 'on', thinkingFormat, effort, budget, maxTokens, maxField }
      if (d.protocol === 'messages' && budget !== undefined && maxTokens === undefined) {
        next.params.maxTokens = budget + 1024
      }
      break
    }
  }
  if (!d.provider && d.protocol === 'chat' && d.params.stream && d.params.includeUsage !== undefined)
    next.params.includeUsage = d.params.includeUsage
  return next
}

function matchesSchema(input: unknown): boolean {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input)
    } catch {
      return false
    }
  }
  return (
    !!input &&
    typeof input === 'object' &&
    Object.keys(input).length === 1 &&
    'ok' in input &&
    input.ok === true
  )
}

function isEcho(tool: unknown): boolean {
  if (!tool || typeof tool !== 'object') return false
  const call = ('function' in tool ? tool.function : tool) as Dict | null
  return call?.name === 'probe_echo' && matchesSchema(call.arguments ?? call.input)
}

const capability: Partial<Record<Probe, RegExp>> = {
  vision: /vision|image|multimodal|图片|图像|视觉|多模态/i,
  structured: /structured|response_format|json[_ ]?schema|output_config|text\.format|结构化/i,
  tools: /tools?|function[_ -]?calling|工具|函数调用/i,
  thinking: /thinking|reasoning|effort|budget_tokens|思考|推理/i,
}

export function judgeProbe(probe: Probe, result: Decoded): 'observed' | 'unsupported' | 'unknown' {
  if (result.status !== 'success') {
    const error = result.error ?? ''
    if (
      /^HTTP (?:401|403|404|408|413|415|429|5\d\d)\b|authentication|media type|mime type|鉴权|媒体类型/i.test(
        error,
      )
    )
      return 'unknown'
    const feature = capability[probe]
    if (
      !feature ||
      result.status !== 'failed' ||
      /unsupported value|supported values|image format|file format|image size|streaming|[图影]片格式|流式|取值|档位/i.test(
        error,
      )
    )
      return 'unknown'
    // The rejected subject must be the capability itself, not a different parameter in the message.
    const subject = `(?:${feature.source})`
    const rejection = new RegExp(
      `(?:unsupported(?: parameter)?|not support|doesn't support|不支持)[\\s:'"\x60]*(?:deep |深度)?${subject}|${subject}(?: inputs?)? (?:is |are )?not supported|${subject}不支持`,
      'i',
    )
    return rejection.test(error) ? 'unsupported' : 'unknown'
  }
  const text = result.text.trim()
  switch (probe) {
    case 'connect':
      return text === 'OK' ? 'observed' : 'unknown'
    case 'vision':
      return /^(?:(?:a\s+)?red\s+square|红色?的?正方形)[.。]?$/i.test(text) ? 'observed' : 'unknown'
    case 'structured':
      return matchesSchema(text) ? 'observed' : 'unknown'
    case 'tools':
      return result.tools?.some(isEcho) ? 'observed' : 'unknown'
    case 'thinking':
      return result.reasoning.trim() || (result.usage.reasoning ?? 0) > 0 ? 'observed' : 'unknown'
  }
}
