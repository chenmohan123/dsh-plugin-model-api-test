import type { Dict, Draft, WireRequest } from '../shared/types.ts'
import { generationEndpoint, generationHeaders } from './encode/endpoint.ts'
import { checkRawInput, formInput, isObject, rawBody } from './encode/input.ts'
import { checkParams, formParams } from './encode/params.ts'

export { buildHeaders, inferProtocol, modelsUrl } from './encode/endpoint.ts'

const inputFields =
  /^(?:model|messages|input|prompt|system|instructions|images|contents|url|baseurl|endpoint|provider)$/
const sessionFields =
  /^(?:previousresponseid|responseid|conversation(id)?|session(id)?|thread(id)?|history|parentmessageid|container|contextid)$/
const credentialFields =
  /^(?:apikey|xapikey|key|headers|authorization|auth|accesstoken|token|password|credentials|secret)$/

function isDeclaration(tool: unknown): boolean {
  if (!isObject(tool)) return false
  if (tool.type === 'function') return typeof (tool.function?.name ?? tool.name) === 'string'
  return (
    (tool.type === undefined || tool.type === 'custom') &&
    typeof tool.name === 'string' &&
    isObject(tool.input_schema)
  )
}

// Only check request fields here. A property named "model" in a tool's JSON Schema is data.
function checkFields(fields: Dict, extra: boolean) {
  for (const [key, value] of Object.entries(fields)) {
    const normalized = key.toLowerCase().replace(/[-_]/g, '')
    if (extra && inputFields.test(normalized)) throw new Error('额外 JSON 不能更改目标或输入')
    if (sessionFields.test(normalized) || (normalized === 'store' && value !== false)) {
      throw new Error('仅支持单轮请求，不能引用历史、会话或开启 store')
    }
    if (credentialFields.test(normalized))
      throw new Error('请求体或额外 JSON 不能包含凭据，请通过密钥和请求头设置')
    if (normalized === 'tools' && (!Array.isArray(value) || !value.every(isDeclaration))) {
      throw new Error('仅允许声明函数工具，不支持托管工具')
    }
    if (
      ['mcpservers', 'enablesearch', 'enablecodeinterpreter', 'websearchoptions'].includes(normalized) &&
      value
    ) {
      throw new Error('单轮测试不支持开启服务端托管工具')
    }
    if (isObject(value) && ['parameters', 'extrabody'].includes(normalized)) checkFields(value, true)
  }
}

function merge(body: Dict, patch: Dict): void {
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('额外 JSON 含无效属性')
    if (isObject(value)) {
      if (!isObject(body[key])) body[key] = {}
      merge(body[key], value)
    } else body[key] = structuredClone(value)
  }
}

export function buildRequest(d: Draft): WireRequest {
  const model = d.model.trim()
  if (!model) throw new Error('请填写模型名')
  const raw = d.raw === undefined ? undefined : rawBody(d.raw)
  if (raw && raw.model !== model) throw new Error('原始请求的模型必须与所选模型一致')
  const hasImages = raw ? checkRawInput(d.protocol, raw) : d.images.length > 0
  const { url, multimodal } = generationEndpoint(d, hasImages)
  let body = raw
  if (!body) {
    const input = formInput(d, multimodal)
    const params = formParams(d)
    body = { model, ...input, ...(d.protocol === 'dashscope' ? { parameters: params } : params) }
    if (d.params.extra !== undefined) {
      if (!isObject(d.params.extra)) throw new Error('额外 JSON 必须是对象')
      checkFields(d.params.extra, true)
      merge(body, d.params.extra)
    }
  }
  checkFields(body, false)
  if (d.protocol === 'dashscope') checkFields(body.input, false)
  if (d.protocol === 'responses') body.store = false
  checkParams(d, body)
  return { url, headers: generationHeaders(d), body }
}
