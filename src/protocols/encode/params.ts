import type { Dict, Draft, Params, Protocol } from '../../shared/types.ts'
import { isObject } from './input.ts'

const lengths = ['max_tokens', 'max_completion_tokens', 'max_output_tokens']
const numericFields = {
  temperature: 'temperature',
  seed: 'seed',
  topP: 'top_p',
  topK: 'top_k',
  frequencyPenalty: 'frequency_penalty',
  presencePenalty: 'presence_penalty',
  repetitionPenalty: 'repetition_penalty',
} as const

function thinking({ params: p, protocol, model }: Draft, out: Dict) {
  const { thinking, budget, thinkingFormat: format = 'auto' } = p
  const effort = p.effort?.trim() || undefined
  if (!thinking && !effort && budget === undefined) return
  if (thinking === 'off' && budget !== undefined) throw new Error('关闭思考时请移除思考预算')
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 0))
    throw new Error('思考预算须为非负整数')

  if (protocol === 'messages') {
    if (budget !== undefined) {
      if (effort || format === 'adaptive') throw new Error('请在自适应思考深度与固定预算之间选择一项')
      if (budget < 1024) throw new Error('Messages 思考预算至少为 1024')
      out.thinking = { type: 'enabled', budget_tokens: budget }
    } else {
      if (format === 'budget' && thinking !== 'off') throw new Error('请填写 Messages 思考预算')
      if (thinking) out.thinking = { type: thinking === 'on' ? 'adaptive' : 'disabled' }
      if (effort) out.output_config = { effort }
    }
    return
  }
  if (protocol === 'dashscope' || (protocol === 'chat' && format === 'qwen')) {
    if (budget !== undefined && effort && /^qwen3\.8-/i.test(model)) {
      throw new Error('Qwen3.8 不支持同时指定思考预算和深度')
    }
    // DashScope and Qwen read enable_thinking and reasoning_effort from parameters;
    // the switch controls the former and effort only expresses depth.
    const enabled = thinking === 'on' ? true : thinking === 'off' ? false : undefined
    if (enabled !== undefined) {
      out.enable_thinking = enabled
      out.chat_template_kwargs = { ...out.chat_template_kwargs, enable_thinking: enabled }
    }
    if (budget !== undefined) out.thinking_budget = budget
    if (effort) out.reasoning_effort = effort
    return
  }
  if (budget !== undefined) throw new Error('当前思考格式不支持预算，请改用深度或切换格式')
  if (protocol === 'chat' && format === 'deepseek') {
    if (thinking) out.thinking = { type: thinking === 'on' ? 'enabled' : 'disabled' }
    if (effort) out.reasoning_effort = effort
    return
  }
  if (protocol === 'responses') {
    if (effort) out.reasoning = { effort }
    else if (thinking === 'on') out.reasoning = { effort: 'medium' }
    return
  }
  // OpenAI-compatible Chat: the switch drives both top-level enable_thinking and
  // chat_template_kwargs.enable_thinking so hosts reading either field agree. Effort
  // is always sent verbatim, including none, and never encodes the switch.
  const enabled = thinking === 'on' ? true : thinking === 'off' ? false : undefined
  if (enabled !== undefined) {
    out.enable_thinking = enabled
    out.chat_template_kwargs = { ...out.chat_template_kwargs, enable_thinking: enabled }
  }
  if (effort) out.reasoning_effort = effort
}

function responseFormat(protocol: Protocol, { format: type, schema }: Params, out: Dict) {
  if (!type) return
  if (type === 'json_schema' && !isObject(schema)) throw new Error('请填写有效的 JSON Schema 对象')
  if (protocol === 'messages') {
    if (type === 'json_object') throw new Error('Messages 不支持 json_object，请选用 JSON Schema')
    if (type === 'json_schema') out.output_config = { ...out.output_config, format: { type, schema } }
    return
  }
  const spec = { name: 'response', schema, strict: true }
  if (protocol === 'responses') out.text = { format: type === 'json_schema' ? { type, ...spec } : { type } }
  else out.response_format = type === 'json_schema' ? { type, json_schema: spec } : { type }
}

function maxField({ protocol, params }: Draft) {
  const field = params.maxField?.trim()
  if (!field || field === 'auto') return protocol === 'responses' ? 'max_output_tokens' : 'max_tokens'
  if (
    !/^[a-zA-Z][\w-]*$/.test(field) ||
    /^(?:constructor|prototype|model|input|headers|system|messages|instructions|parameters|stream|store|tools)$/i.test(
      field,
    )
  ) {
    throw new Error('输出长度字段无效，请使用独立的参数名')
  }
  return field
}

/** Suppress an incompatible preset only. A manually entered zero is intentional. */
export function omitDefaultTemperature(d: Draft) {
  const p = d.params
  if (d.raw !== undefined || p.temperature !== 0 || p.temperatureExplicit || p.extra?.temperature !== undefined)
    return false
  const model = d.model.trim().toLowerCase()
  const claude = /^claude-(?:opus-4-[789]|(?:opus|sonnet|haiku|fable)-5)(?:-|$)/.test(model)
  if (d.protocol === 'messages' || (d.provider && claude)) {
    return (
      claude ||
      p.thinking === 'on' ||
      p.budget !== undefined ||
      ['adaptive', 'enabled'].includes(p.extra?.thinking?.type)
    )
  }
  if (d.protocol !== 'chat' && d.protocol !== 'responses') return false
  const effort =
    p.extra?.reasoning?.effort ??
    p.extra?.reasoning_effort ??
    p.effort ??
    (p.thinking === 'on' ? 'medium' : 'none')
  return (
    /^o(?:1|3|4)(?:-|$)/.test(model) ||
    /^gpt-5(?:$|-(?:mini|nano|pro|codex|\d{4})(?:-|$))/.test(model) ||
    (/^gpt-5\.[12](?:-|$)/.test(model) && effort !== 'none')
  )
}

// Use a protocol-specific default so old presets and parameter resets need no migration.
export function streamUsage(p: Params) {
  return p.includeUsage ?? true
}

export function formParams(d: Draft): Dict {
  const { protocol, params: p } = d
  const out: Dict = {}
  for (const key of Object.keys(numericFields) as (keyof typeof numericFields)[]) {
    if (p[key] === undefined) continue
    if (key === 'temperature' && omitDefaultTemperature(d)) continue
    const name = numericFields[key]
    if (
      (protocol === 'responses' || protocol === 'messages') &&
      (key === 'seed' || name.endsWith('_penalty') || (protocol === 'responses' && key === 'topK'))
    ) {
      throw new Error(`此协议不原生支持 ${name}，兼容扩展可通过额外 JSON 传入`)
    }
    if (!Number.isFinite(p[key])) throw new Error(`${name} 必须是有限数值`)
    out[name] = p[key]
  }
  if (p.stop !== undefined) {
    if (protocol === 'responses') throw new Error('Responses 不原生支持 stop，兼容扩展可通过额外 JSON 传入')
    out[protocol === 'messages' ? 'stop_sequences' : 'stop'] = p.stop
  }
  if (typeof p.includeUsage === 'boolean' && (!p.stream || protocol !== 'chat'))
    throw new Error('仅 Chat 流式请求支持设置流式用量选项')
  const usage = streamUsage(p)
  if (!d.provider && protocol === 'chat' && (p.extra?.stream ?? p.stream) && usage !== 'omit')
    out.stream_options = { include_usage: usage }
  if (p.tools !== undefined) out.tools = p.tools
  thinking(d, out)
  responseFormat(protocol, p, out)
  if (protocol === 'dashscope') {
    out.result_format = 'message'
    if (p.stream) out.incremental_output = true
  } else out.stream = p.stream
  const max = p.maxTokens ?? (protocol === 'messages' ? 1024 : undefined)
  if (max !== undefined) {
    const key = maxField(d)
    if (key in out || !Number.isSafeInteger(max) || max <= 0)
      throw new Error('请检查输出上限的字段名和正整数值')
    out[key] = max
  }
  return structuredClone(out)
}

export function checkParams(d: Draft, body: Dict) {
  if ('stream' in body && typeof body.stream !== 'boolean') throw new Error('stream 必须为布尔值')
  const out = d.protocol === 'dashscope' ? (body.parameters ?? {}) : body
  if (!isObject(out)) throw new Error('parameters 必须是 JSON 对象')
  const fields = new Set(lengths)
  if (d.raw === undefined && d.params.maxTokens !== undefined) fields.add(maxField(d))
  if ([...fields].filter((key) => key in out).length > 1) throw new Error('请只保留一个输出长度上限字段')
  if (d.protocol === 'messages') {
    const key = d.raw === undefined ? maxField(d) : 'max_tokens'
    if (!Number.isSafeInteger(out[key]) || out[key] < 1)
      throw new Error('Messages 需要正整数输出上限 max_tokens')
    if (out.thinking?.budget_tokens >= out[key]) throw new Error('Messages 思考预算必须小于输出上限 max_tokens')
  }
}
