import type { Prompt, Translate } from '../shared/types.ts'

type ParseResult =
  | { value: unknown; error?: never }
  | { value?: never; error: { line: number; column: number } }

// Keep the original lexemes. JSON.parse/stringify would round IDs, discard duplicate
// keys and change escape sequences. Scanning strings directly also handles large data URLs.
function* lex(text: string) {
  const atom = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|\s+|./y
  let i = 0
  while (i < text.length) {
    const start = i
    if (text[i] === '"') {
      i++
      while (i < text.length) {
        const ch = text[i++]
        if (ch === '"') break
        if (ch === '\\' && i < text.length) i++
      }
    } else {
      atom.lastIndex = i
      atom.exec(text)
      i = atom.lastIndex
    }
    yield text.slice(start, i)
  }
}

// V8 omits the offset for unexpected tokens where a JSON value should start.
function invalidOffset(text: string) {
  let offset = 0
  let prev = ''
  for (const token of lex(text)) {
    const start = offset
    offset += token.length
    if (/^\s/.test(token)) continue
    if (
      ['', '[', ',', ':'].includes(prev) &&
      [']', '}', ',', ':'].includes(token) &&
      !(prev === '[' && token === ']')
    )
      return start
    if (token.length === 1 && !/[{}[\]":,0-9]/.test(token)) {
      const literal = ['true', 'false', 'null'].find((s) => s[0] === token)
      if (literal) {
        for (let i = 0; i < literal.length; i++) if (text[start + i] !== literal[i]) return start + i
      }
      return start
    }
    prev = token
  }
  return offset
}

export function parseJson(text: string): ParseResult {
  try {
    return { value: JSON.parse(text) }
  } catch (error) {
    const match = /at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(String(error))
    const offset = match ? Number(match[1]) : invalidOffset(text)
    const lines = text.slice(0, offset).split(/\r\n?|\n/)
    return { error: { line: lines.length, column: lines.at(-1)!.length + 1 } }
  }
}

export function syntaxError(text: string, t: Translate) {
  const pos = parseJson(text).error
  return pos
    ? t(
        `JSON 语法错误，第 ${pos.line} 行第 ${pos.column} 列`,
        `Invalid JSON at line ${pos.line}, column ${pos.column}`,
      )
    : ''
}

export function promptIssue(prompt: Prompt, t: Translate) {
  for (const field of ['user', 'system'] as const) {
    if (prompt[`${field}Mode`] !== 'json' || !prompt[field]) continue
    const error = syntaxError(prompt[field], t)
    if (error) {
      const name = field === 'user' ? t('用户提示词', 'User prompt') : t('系统提示词', 'System prompt')
      return { field, message: `${name} · ${error}` }
    }
  }
}

export function scheduleSyntax(text: string, t: Translate, show: (message: string) => void) {
  const timer = setTimeout(() => show(syntaxError(text, t)), 500)
  return () => clearTimeout(timer)
}

export function formatJson(text: string, format: 'compact' | 'pretty') {
  if (parseJson(text).error) return text
  let out = '',
    prev = '',
    depth = 0
  for (const token of lex(text)) {
    if (/^\s/.test(token)) continue
    if (format === 'pretty') {
      const open = prev === '{' || prev === '['
      const close = token === '}' || token === ']'
      if (close) depth--
      if (prev === ':') out += ' '
      if (prev === ',' || open !== close) out += '\n' + '  '.repeat(Math.min(depth, 48))
      if (token === '[' || token === '{') depth++
      prev = token
    }
    out += token
  }
  return out
}

type Token = { text: string; kind: 'key' | 'string' | 'number' | 'literal' | 'plain' }

export function tokens(text: string) {
  const parts: Token[] = []
  let offset = 0
  const colon = /\s*:/y
  for (const token of lex(text)) {
    // Bound both the node count and the work spent scanning long non-JSON output.
    if (parts.length >= 5000 || offset >= 128 * 1024) {
      parts.push({ text: text.slice(offset), kind: 'plain' })
      break
    }
    offset += token.length
    colon.lastIndex = offset
    const kind =
      token[0] === '"'
        ? colon.test(text)
          ? 'key'
          : 'string'
        : /^[-\d]/.test(token)
          ? 'number'
          : /^(true|false|null)$/.test(token)
            ? 'literal'
            : 'plain'
    if (kind === 'plain' && parts.at(-1)?.kind === kind) parts.at(-1)!.text += token
    else parts.push({ text: token, kind })
  }
  return parts
}

// Display only. The clipboard, editor and request all retain the complete source.
export function foldImages(text: string) {
  // V8's regexp stack can overflow on multi-MiB images with a {1024,} quantifier.
  return text.replace(
    /("(?:data:image\/(?:png|jpeg|webp);base64,|data"\s*:\s*"))([a-z0-9+/]+={0,2})"/gi,
    (original, prefix, data) => (data.length < 1024 ? original : `${prefix}… [Base64 × ${data.length}]"`),
  )
}
