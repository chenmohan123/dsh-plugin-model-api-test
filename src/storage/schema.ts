import { z } from 'zod'

const text = z.string().trim().min(1)
const mode = z.enum(['text', 'json'])
const optionalNumber = z.number().optional()
const optionalBoolean = z.boolean().optional()
const optionalString = z.string().optional()

// Do not classify max_tokens, token budgets, etc. as credentials.
function sensitive(name: string): boolean {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  return /authorization|authentication|cookie|apikey|accesskey|subscriptionkey|secret|password|passwd|signature|credential|session|authtoken|previousresponse|conversation/.test(key)
    || /(?:token|auth|key)$/.test(key) || ['sig', 'pwd', 'code'].includes(key)
}

export function privateHeader(name: string, value: string, key = '') {
  return sensitive(name) || /^\s*(?:bearer|basic)\s+\S|^\s*sk-[a-z0-9_-]{8,}/i.test(value)
    || !!key && value.includes(key)
}

const url = text.transform((value, ctx) => {
  const parsed = URL.parse(value)
  if (!parsed || !/^https?:\/\//i.test(value) || parsed.username || parsed.password) {
    ctx.addIssue({ code: 'custom', message: 'Invalid endpoint' })
    return z.NEVER
  }
  parsed.hash = ''
  const keys = [...parsed.searchParams.keys()].filter(sensitive)
  if (!keys.length) return value.split('#')[0]
  for (const key of keys) parsed.searchParams.delete(key)
  return parsed.href
})

export const headers = z.record(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/), z.string().regex(/^[^\r\n\0]*$/))
export const connection = z.object({
  id: text, name: text, protocol: z.enum(['chat', 'responses', 'messages', 'dashscope']),
  url, listUrl: z.union([url, z.literal('')]).optional(), exact: optionalBoolean,
  auth: z.enum(['auto', 'bearer', 'x-api-key', 'none']).optional(), version: optionalString,
  dashMode: z.enum(['auto', 'text', 'multimodal']).optional(), timeout: z.number().min(1).max(3600),
  headers: headers.transform(fields => Object.fromEntries(Object.entries(fields).filter(([name, value]) => !privateHeader(name, value)))),
})

const transient = /^(?:messages?|system|user|prompt|input|instructions|images?|image_url|raw|request|response|history|conversation|previous_response_id|headers|binding|stored|__proto__|constructor|prototype)$/i
type Json = z.infer<ReturnType<typeof z.json>>
function portable(value: Json, properties = false): Json {
  if (Array.isArray(value)) return value.map(item => portable(item))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value)
    .filter(([name]) => properties || (!sensitive(name) && !transient.test(name)))
    .map(([name, item]) => [name, portable(item, ['properties', '$defs', 'definitions', 'patternProperties'].includes(name))]))
}

const extension = z.record(z.string(), z.json()).transform(value => portable(value) as Record<string, Json>)
const params = z.object({
  stream: z.boolean(), temperature: optionalNumber, thinking: z.enum(['on', 'off']).optional(),
  thinkingFormat: z.enum(['auto', 'effort', 'deepseek', 'qwen', 'adaptive', 'budget']).optional(),
  effort: optionalString, budget: optionalNumber, seed: optionalNumber, maxTokens: optionalNumber,
  maxField: optionalString, topP: optionalNumber, topK: optionalNumber, frequencyPenalty: optionalNumber,
  presencePenalty: optionalNumber, repetitionPenalty: optionalNumber, stop: z.array(z.string()).optional(),
  includeUsage: optionalBoolean, format: z.enum(['text', 'json_object', 'json_schema']).optional(),
  schema: extension.optional(), extra: extension.optional(), tools: z.array(extension).optional(),
})
const info = z.object({
  id: text, name: optionalString, provider: optionalString, context: optionalNumber,
  maxInput: optionalNumber, maxOutput: optionalNumber, vision: optionalBoolean, tools: optionalBoolean,
  structured: optionalBoolean, thinking: optionalBoolean, efforts: z.array(z.string()).optional(),
  price: optionalString, source: optionalString,
})
export const model = z.object({
  id: text, name: text, model: text, connectionId: text.optional(), provider: text.optional(),
  params, note: optionalString, info: info.optional(),
}).refine(item => !!item.connectionId !== !!item.provider)

export const template = z.object({
  id: text, name: text, system: z.string(), user: z.string(), systemMode: mode, userMode: mode,
})

export const library = z.object({
  revision: z.int().nonnegative(), connections: z.array(connection), models: z.array(model),
  templates: z.array(template), defaultModel: optionalString, defaultTemplate: optionalString,
})
const binding = z.string().regex(/^cred-[a-f0-9-]{36}$/)
export const stateSchema = library.extend({
  connections: z.array(connection.extend({ binding: binding.optional() })),
  retired: z.array(binding).default([]),
})
export type State = z.infer<typeof stateSchema>
export type StoredConnection = State['connections'][number]

// Zod issues can quote user input. Keep diagnostics at the field/operation level.
export function parse<T>(schema: z.ZodType<T>, value: unknown, message = '配置无效，请检查名称、地址和参数。') {
  const result = schema.safeParse(value)
  if (!result.success) throw new Error(message)
  return result.data
}
