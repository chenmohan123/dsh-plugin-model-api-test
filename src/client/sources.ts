import { sensitive } from '../shared/credentials.ts'
import type { Draft, Library, ModelInfo, SavedConnection, SavedModel, Translate } from '../shared/types.ts'
import { dshId } from './state.ts'

const credential = /\bsk-[\w-]{8,}|\b(?:bearer|basic)\s+\S/i

function host(url: string) {
  try {
    const { protocol, host } = new URL(url)
    return /^https?:$/.test(protocol) && !credential.test(host) ? host : ''
  } catch {
    return ''
  }
}

// Names may be pasted from an endpoint or an authorization header, including in imported libraries.
export function displayName(value: string): string {
  const text = value.trim()
  if (/^https?:\/\//i.test(text)) return host(text) || '•••'
  if (/\/\/|\?/.test(text) || credential.test(text)) return '•••'
  for (const [, key] of text.matchAll(/(?<![\w-])([\w-]+)\s*[:=]/g)) if (sensitive(key)) return '•••'
  return text
}

// Each refresh replaces the library snapshot. Share its display-only index across lists and results.
const indexes = new WeakMap<SavedConnection[], Map<string, string>>()
function connectionLabels({ connections }: Library) {
  const cached = indexes.get(connections)
  if (cached) return cached
  const labels = new Map<string, string>()
  const names = new Map<string, SavedConnection[]>()
  for (const c of connections) {
    const name = displayName(c.name)
    const group = names.get(name)
    if (group) group.push(c)
    else names.set(name, [c])
  }
  for (const [name, group] of names) {
    if (group.length === 1) {
      labels.set(group[0].id, name)
      continue
    }
    const peers = new Map<string, string[]>()
    for (const [i, c] of group.entries()) {
      const endpoint = host(c.url)
      const label = endpoint && endpoint !== name ? `${name} · ${endpoint}` : name
      const ids = peers.get(label)
      if (ids) ids.push(c.id)
      else peers.set(label, [c.id])
      if (!endpoint) labels.set(c.id, `${name} #${i + 1}`)
    }
    for (const [label, ids] of peers) {
      ids.forEach((id, i) => labels.set(id, ids.length > 1 ? `${label} #${i + 1}` : (labels.get(id) ?? label)))
    }
  }
  indexes.set(connections, labels)
  return labels
}

export function connectionLabel(c: SavedConnection, lib: Library): string {
  return connectionLabels(lib).get(c.id) ?? displayName(c.name)
}

function dshLabel(provider?: string) {
  return provider ? `DSH · ${displayName(provider)}` : 'DSH'
}

export function sourceLabel(m: SavedModel, lib: Library): string {
  if (m.provider) return dshLabel(m.provider)
  return m.connectionId ? (connectionLabels(lib).get(m.connectionId) ?? '') : ''
}

export function modelLabel(m: SavedModel, lib: Library): string {
  return [displayName(m.name), sourceLabel(m, lib)].filter(Boolean).join(' · ')
}

export function currentSource(d: Draft, lib: Library) {
  const c = lib.connections.find((item) => item.id === d.connectionId)
  // A draft on a shared connection has no matching option. Only a pure temporary draft selects ''.
  const route = d.provider ? dshId({ id: d.model, provider: d.provider }) : d.connectionId ? undefined : ''
  return {
    id: d.modelId ?? route,
    source: d.provider ? dshLabel(d.provider) : c ? connectionLabel(c, lib) : '',
    count: c ? lib.models.filter((m) => m.connectionId === c.id).length : undefined,
  }
}

interface Option {
  id: string
  group: 'temporary' | 'saved' | 'dsh'
  name: string
  model: string
  source: string
}

export function pickerOptions(lib: Library, catalog: ModelInfo[], t: Translate): Option[] {
  return [
    { id: '', group: 'temporary', name: t('临时连接', 'Temporary connection'), model: '', source: '' },
    ...lib.models.map(
      (m): Option => ({
        id: m.id,
        group: 'saved',
        name: displayName(m.name),
        model: displayName(m.model),
        source: sourceLabel(m, lib),
      }),
    ),
    ...catalog.map(
      (m): Option => ({
        id: dshId(m),
        group: 'dsh',
        name: displayName(m.name || m.id),
        model: displayName(m.id),
        source: dshLabel(m.provider),
      }),
    ),
  ]
}

export function filterOptions(options: Option[], query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  if (!terms[0]) return options
  return options.filter(({ name, model, source }) => {
    const text = `${name} ${model} ${source}`.toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

export function moveCursor(rows: Option[], index: number, action: 'next' | 'previous') {
  if (!rows.length) return
  const next = index + (action === 'next' ? 1 : -1)
  return rows[(next + rows.length) % rows.length].id
}

export function pickerKey(
  e: Pick<KeyboardEvent, 'key' | 'isComposing' | 'repeat' | 'ctrlKey' | 'metaKey'>,
  open: boolean,
) {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    if (e.ctrlKey || e.metaKey) return open ? 'block' : undefined
    if (e.repeat) return 'block'
    return open ? 'select' : 'open'
  }
  if (e.key === 'ArrowDown') return open ? 'next' : 'open'
  if (e.key === 'ArrowUp') return open ? 'previous' : 'open'
  if (open && e.key === 'Escape') return 'close'
}
