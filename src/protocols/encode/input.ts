import type { Dict, Draft, Protocol } from '../../shared/types.ts'

const MiB = 1024 * 1024

/** Check the encoded length before decoding. Only the signature needs to be materialized. */
function images(protocol: Protocol, urls: string[], sizes?: number[]) {
  if (urls.length > 8) throw new Error('每次最多支持 8 张图片')
  const limit = protocol === 'messages' ? 5 : 10
  let total = 0
  return urls.map((url, i) => {
    const match = typeof url === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url)
    if (!match) throw new Error('请使用本地 PNG、JPEG 或 WebP 图片，暂不支持图片链接')
    const mime = match[1]
    const data = url.slice(match[0].length)
    const size = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    if (size > limit * MiB) throw new Error(`当前协议单张图片不能超过 ${limit} MiB`)
    total += size
    if (total > 20 * MiB) throw new Error('图片合计不能超过 20 MiB')
    if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('图片 base64 编码无效')
    if (sizes && sizes[i] !== size) throw new Error('图片实际大小与声明大小不一致')
    const head = atob(data.slice(0, 16))
    const matches =
      mime === 'image/png'
        ? head.startsWith('\x89PNG\r\n\x1a\n')
        : mime === 'image/jpeg'
          ? head.startsWith('\xff\xd8\xff')
          : head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP'
    if (!matches) throw new Error('图片内容与声明的格式不一致')
    return { url, mime, data }
  })
}

function parseJson(text: string, field: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${field} JSON 格式无效，请检查语法`)
  }
}

export function rawBody(text: string): Dict {
  const body = parseJson(text, '原始请求')
  if (!isObject(body)) throw new Error('原始请求必须是 JSON 对象')
  return body
}

export function isObject(value: unknown): value is Dict {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function formInput(d: Draft, multimodal: boolean): Dict {
  const { protocol, system, user } = d
  if (!user.trim() && !d.images.length) throw new Error('请填写用户输入或添加图片')
  if (system && d.systemMode === 'json') parseJson(system, '系统提示词')
  if (user && d.userMode === 'json') parseJson(user, '用户提示词')
  const photos = images(
    protocol,
    d.images.map((img) => img.data),
    d.images.map((img) => img.size),
  )
  const texts = user ? [{ type: 'text', text: user }] : []

  if (protocol === 'responses') {
    const content = [
      ...(user ? [{ type: 'input_text', text: user }] : []),
      ...photos.map((img) => ({ type: 'input_image', image_url: img.url })),
    ]
    return {
      ...(system && { instructions: system }),
      input: photos.length ? [{ role: 'user', content }] : user,
      store: false,
    }
  }
  if (protocol === 'messages') {
    const blocks = photos.map((img) => ({
      type: 'image',
      source: { type: 'base64', media_type: img.mime, data: img.data },
    }))
    const content = photos.length ? [...blocks, ...texts] : user
    return { ...(system && { system }), messages: [{ role: 'user', content }] }
  }
  const messages = []
  if (system) messages.push({ role: 'system', content: multimodal ? [{ text: system }] : system })
  if (protocol === 'dashscope') {
    const content = multimodal
      ? [...photos.map((img) => ({ image: img.url })), ...(user ? [{ text: user }] : [])]
      : user
    messages.push({ role: 'user', content })
    return { input: { messages } }
  }
  const blocks = photos.map((img) => ({ type: 'image_url', image_url: { url: img.url } }))
  messages.push({ role: 'user', content: photos.length ? [...texts, ...blocks] : user })
  return { messages }
}

function invalidInput(): never {
  throw new Error('仅支持单轮输入，请保留一条用户消息，可选择添加系统提示词，移除历史引用和工具结果')
}

/** Accept only input blocks. In particular, a Responses item reference is not a user prompt. */
function checkContent(protocol: Protocol, content: unknown, urls?: string[]) {
  if (typeof content === 'string') {
    if (!content.trim()) invalidInput()
    return
  }
  if (!Array.isArray(content)) invalidInput()
  let hasInput = false
  for (const block of content) {
    if (!isObject(block) || 'id' in block || 'role' in block) invalidInput()
    const textType = protocol === 'responses' ? 'input_text' : protocol === 'dashscope' ? undefined : 'text'
    if (block.type === textType && typeof block.text === 'string' && !('image' in block)) {
      if (block.text.trim()) hasInput = true
      continue
    }
    if (!urls) invalidInput()
    if (protocol === 'chat' && block.type === 'image_url') urls.push(block.image_url?.url)
    else if (protocol === 'responses' && block.type === 'input_image' && !('file_id' in block))
      urls.push(block.image_url)
    else if (protocol === 'messages' && block.type === 'image' && block.source?.type === 'base64') {
      urls.push(`data:${block.source.media_type};base64,${block.source.data}`)
    } else if (protocol === 'dashscope' && typeof block.image === 'string') urls.push(block.image)
    else invalidInput()
    hasInput = true
  }
  if (!hasInput) invalidInput()
}

/** Returns whether the raw body requires a multimodal endpoint, independently of form state. */
export function checkRawInput(protocol: Protocol, body: Dict): boolean {
  const dash = protocol === 'dashscope'
  const responses = protocol === 'responses'
  if (
    ('input' in body && !dash && !responses) ||
    ('messages' in body && (dash || responses)) ||
    'prompt' in body
  )
    invalidInput()
  if (dash && (!isObject(body.input) || 'prompt' in body.input)) invalidInput()
  if ('instructions' in body && (!responses || typeof body.instructions !== 'string')) invalidInput()
  if ('system' in body) {
    if (protocol !== 'messages') invalidInput()
    checkContent(protocol, body.system)
  }
  const messages = dash ? body.input?.messages : responses ? body.input : body.messages
  if (responses && typeof messages === 'string') {
    checkContent(protocol, messages)
    return false
  }
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 2) invalidInput()
  const urls: string[] = []
  for (const [i, message] of messages.entries()) {
    if (
      !isObject(message) ||
      'id' in message ||
      'tool_calls' in message ||
      'function_call' in message ||
      ('type' in message && message.type !== 'message')
    )
      invalidInput()
    const user = i === messages.length - 1
    if (
      user
        ? message.role !== 'user'
        : protocol === 'messages' || !['system', 'developer'].includes(message.role)
    )
      invalidInput()
    checkContent(protocol, message.content, user ? urls : undefined)
  }
  images(protocol, urls)
  return urls.length > 0
}
