import type { Connection } from './types.ts'
import { privateHeader, sensitive } from './credentials.ts'

// Project the same URL for the save summary and the persisted connection.
export function savedUrl(value: string): string | undefined {
  const text = value.trim()
  const parsed = URL.parse(text)
  if (!parsed || !/^https?:\/\//i.test(text) || parsed.username || parsed.password) return undefined
  parsed.hash = ''
  const keys = [...parsed.searchParams.keys()].filter(sensitive)
  if (!keys.length) return text.split('#')[0]
  for (const key of keys) parsed.searchParams.delete(key)
  return parsed.href
}

// Order and defaults are part of the v1 credential binding format.
function targetFields(c: Connection) {
  return {
    protocol: c.protocol,
    url: c.url,
    listUrl: c.listUrl || '',
    auth: c.auth ?? 'auto',
    exact: c.exact ?? false,
    version: c.version ?? '',
    dashMode: c.dashMode ?? 'auto',
  }
}

export function connectionTarget(c: Connection) {
  return JSON.stringify(Object.values(targetFields(c)))
}

// Metadata can be tenant-specific even when the credential binding is unchanged.
// Match HTTP header names case-insensitively without storing a second copy of the headers.
function routingHeaders(c: Connection) {
  const fields = new Map<string, string>()
  for (const [name, value] of Object.entries(c.headers)) {
    if (!privateHeader(name, value)) fields.set(name.toLowerCase(), value.trim())
  }
  return fields
}

export function sameMetadataTarget(a: Connection, b: Connection) {
  if (connectionTarget(a) !== connectionTarget(b)) return false
  const left = routingHeaders(a),
    right = routingHeaders(b)
  if (left.size !== right.size) return false
  for (const [key, value] of left) if (right.get(key) !== value) return false
  return true
}

export function connectionSettings(c: Connection) {
  return {
    ...targetFields(c),
    timeout: c.timeout,
    headers: JSON.stringify(
      Object.keys(c.headers)
        .sort()
        .map((name) => [name, c.headers[name]]),
    ),
  }
}

export type ConnectionField = keyof ReturnType<typeof connectionSettings>

export function changedSettings(previous: Connection, next: Connection): ConnectionField[] {
  const before = connectionSettings(previous)
  const after = connectionSettings(next)
  return (Object.keys(before) as ConnectionField[]).filter((field) => before[field] !== after[field])
}
