import type { Draft, Library, LibraryAction, ModelInfo, Translate } from '../shared/types.ts'
import { normalizeWindows, setLocalWindow, validWindow } from '../shared/contextWindow.ts'
import { connectionTarget } from '../shared/connection.ts'
import { detailResult, savedMetadata, savedTarget, type DetailResult } from './overlays.ts'

export interface ContextBadge {
  text: string
  hint: string
}

export function sameWindowDraft(before: Draft, after: Draft) {
  return (
    before.model === after.model &&
    before.provider === after.provider &&
    before.modelId === after.modelId &&
    before.connectionId === after.connectionId &&
    connectionTarget(before) === connectionTarget(after) &&
    before.key === after.key &&
    !!before.stored === !!after.stored &&
    Object.keys(before.headers).length === Object.keys(after.headers).length &&
    Object.entries(before.headers).every(([key, value]) => after.headers[key] === value)
  )
}
export function recoverWindow(draft: Draft, lib: Library, lookup: DetailResult) {
  const saved = savedTarget(draft, lib)
  const connection = lib.connections.find((c) => c.id === draft.connectionId)
  if (!saved || draft.connectionVersion !== connection?.recordVersion) {
    // Keep the user's test text and endpoint, but never rebind to another account automatically.
    return {
      attached: false,
      lookup,
      draft: {
        ...draft,
        revision: lib.revision,
        stored: false,
        modelId: undefined,
        modelVersion: undefined,
        connectionId: undefined,
        connectionVersion: undefined,
      },
    }
  }
  const next = { ...draft, revision: lib.revision, modelVersion: saved.recordVersion }
  return {
    draft: next,
    attached: true,
    lookup: draft.modelVersion === saved.recordVersion ? lookup : detailResult(savedMetadata(next, lib)),
  }
}

export function applyWindow(lookup: DetailResult | undefined, id: string, local?: number): DetailResult {
  const info = setLocalWindow(lookup?.info, id, local)
  if (!info && lookup?.status === 'previous') return { status: 'missing' }
  return { ...lookup, status: lookup?.status ?? 'previous', info }
}

function compact(tokens: number) {
  if (tokens < 1000) return String(tokens)
  // Prefer exact binary capacities; some services advertise decimal token counts.
  if (tokens % 1048576 === 0) return `${tokens / 1048576}M`
  if (tokens % 1000000 === 0) return `${tokens / 1000000}M`
  if (tokens % 1024 === 0 && tokens < 1048576) return `${tokens / 1024}K`
  if (tokens % 1000 === 0 && tokens < 1000000) return `${tokens / 1000}K`
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(tokens)
}

export function contextBadge(
  info: ModelInfo | undefined,
  t: Translate,
  lookup?: DetailResult,
): ContextBadge | undefined {
  if (!info) return
  const { context, localContext, source } = normalizeWindows(info)
  const tokens = localContext ?? context
  if (!validWindow(tokens)) return
  const local = localContext !== undefined
  const origin = local
    ? t('本地手填', 'Manual override')
    : lookup?.status !== 'current' || lookup.cached?.has('context')
      ? t('服务端缓存', 'Cached server value')
      : source === 'catalog'
        ? t('模型列表', 'Model list')
        : source === 'DSH'
          ? 'DSH'
          : 'API'
  const value = t('上下文窗口：', 'Context window: ') + tokens.toLocaleString('en-US') + ' tokens · ' + origin
  const server =
    local && context ? t('；服务端：', '; server: ') + context.toLocaleString('en-US') + ' tokens' : ''
  return { text: compact(tokens), hint: value + server }
}

// undefined means follow the server. Invalid input must never silently clear an override.
export function parseWindowInput(text: string): number | undefined | null {
  const value = text.trim()
  if (!value) return undefined
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) return null
  const count = Number(value.replaceAll(',', ''))
  return validWindow(count) ? count : null
}

export function contextAction(
  d: Draft,
  lib: Library,
  info: ModelInfo | undefined,
  local: number | undefined,
): Extract<LibraryAction, { op: 'context' }> | undefined {
  const saved = savedTarget(d, lib)
  if (!saved) return
  const connection = lib.connections.find((c) => c.id === saved.connectionId)
  if (
    d.modelVersion !== saved.recordVersion ||
    d.connectionVersion !== connection?.recordVersion ||
    (info && info.id !== saved.model)
  )
    throw Error('模型已更改，请刷新后重试。 / Model changed. Refresh and retry.')
  return {
    op: 'context',
    revision: lib.revision,
    id: saved.id,
    context: info && normalizeWindows(info).context,
    localContext: local ?? null,
  }
}
