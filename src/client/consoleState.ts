import type { Draft, Library, LibraryAction, ModelInfo, Translate } from '../shared/types.ts'
import { builtins, defaults } from '../shared/defaults.ts'
import { savedDraft } from '../shared/jobs.ts'
import { applyOrder, materializeOrder, moveOrder, savedGroupId } from '../shared/order.ts'
import { buildRequest } from '../protocols/request.ts'
import { omitDefaultTemperature } from '../protocols/encode/params.ts'
import { displayName, pickerOptions } from './sources.ts'
import { contextBadge, type ContextBadge } from './contextWindow.ts'
import { detailResult } from './overlays.ts'
import { dshId, promptOnly, type Row, type TestMode } from './state.ts'

export interface SourceGroup {
  id: string
  label: string
  kind: 'connection' | 'preset' | 'catalog'
  items: { id: string; name: string; model: string; source: string; capacity?: ContextBadge }[]
}
export interface RunSnapshot {
  rows: Row[]
  batch: boolean
  signature: string
}
export type Runs = Partial<Record<TestMode, RunSnapshot>>
export function modelEntry(mode: TestMode, collapsed: boolean, narrow: boolean) {
  const sidebar = !collapsed && !narrow
  const library = mode === 'quick' ? 'models' : 'targets'
  return { sidebar, library, header: sidebar && mode === 'quick' ? undefined : 'models' } as const
}

export function draftChoice(id: string, selected: string | undefined, targets: string[]) {
  if (id === selected) return 'current'
  // A current-form switch must not silently merge two checked comparison targets.
  return targets.includes('current') && targets.includes(id) ? 'duplicate' : 'switch'
}

export function treeEnterTarget(
  multi: boolean,
  query: boolean,
  selected: string | undefined,
  first: string | undefined,
) {
  return multi || query ? first : selected
}

export function treeKey(
  e: Pick<KeyboardEvent, 'key' | 'isComposing' | 'repeat' | 'ctrlKey' | 'metaKey'>,
  inSearch: boolean,
  hasQuery: boolean,
) {
  if (e.isComposing) return
  if (e.key === 'Escape' && hasQuery) return 'clear'
  if (e.key === 'Enter') {
    if (e.ctrlKey || e.metaKey || e.repeat) return 'block'
    if (inSearch) return 'select'
  }
  if (e.key === 'ArrowDown') return 'next'
  if (e.key === 'ArrowUp') return 'previous'
}

export function modelGroups(lib: Library, catalog: ModelInfo[], t: Translate): SourceGroup[] {
  const saved = new Map(lib.models.map((m) => [m.id, m]))
  const managed = new Map(catalog.map((m) => [dshId(m), m]))
  const groups = new Map<string, SourceGroup>()
  for (const item of pickerOptions(lib, catalog)) {
    const m = saved.get(item.id)
    const id = m ? savedGroupId(m) : `catalog:${item.source}`
    const group: SourceGroup = groups.get(id) ?? {
      id,
      kind: m?.connectionId ? 'connection' : m ? 'preset' : 'catalog',
      label: m?.provider ? `${t('已保存', 'Saved')} · ${item.source}` : item.source,
      items: [],
    }
    if (!groups.has(id)) groups.set(id, group)
    // Use the same catalog fallback as the active model so selecting a preset cannot add a badge.
    const stored = m && m.info?.id === m.model ? m.info : undefined
    const info = m?.provider
      ? detailResult(stored, managed.get(dshId({ provider: m.provider, id: m.model }))).info
      : m
        ? stored
        : managed.get(item.id)
    group.items.push({
      ...item,
      capacity: contextBadge(info, t, m ? undefined : { status: 'current' }),
    })
  }
  for (const group of groups.values()) {
    if (group.kind === 'catalog') group.items = applyOrder(group.items, lib.catalogOrder)
  }
  return applyOrder([...groups.values()], lib.groupOrder)
}

export type TreeItem = { kind: 'groups' | 'models'; id: string }
export type TreeDrop = TreeItem & { after: boolean }

export function treeReorder(
  lib: Library,
  groups: SourceGroup[],
  active: TreeItem,
  target: TreeDrop,
): Extract<LibraryAction, { op: 'reorder' | 'reorderCatalog' }> | undefined {
  if (active.kind !== target.kind) return
  const { revision } = lib
  if (active.kind === 'groups') {
    const order = groups.map((g) => g.id)
    const ids = moveOrder(order, order, active.id, target.id, target.after)
    if (ids) return { op: 'reorder', kind: 'groups', ids, revision }
    return
  }
  const group = groups.find((g) => g.items.some((m) => m.id === active.id))
  if (!group) return
  const members = group.items.map((m) => m.id)
  if (group.kind === 'catalog') {
    const ids = moveOrder(members, members, active.id, target.id, target.after)
    if (!ids) return
    // Only the order within this catalog group changes. Leave other providers alone.
    const changed = new Set(members)
    return {
      op: 'reorderCatalog',
      ids: [...ids, ...(lib.catalogOrder ?? []).filter((id) => !changed.has(id))],
      revision,
    }
  }
  // The flat library can interleave groups. Keep the slots of all other saved entries.
  const order = materializeOrder(
    lib.modelOrder,
    lib.models.map((m) => m.id),
  )
  const ids = moveOrder(order, members, active.id, target.id, target.after)
  if (ids) return { op: 'reorder', kind: 'models', ids, revision }
}

export function afterReorder(draft: Draft, fromRevision: number, next: Library): Draft {
  return draft.revision === fromRevision ? { ...draft, revision: next.revision } : draft
}

export function filterGroups(groups: SourceGroup[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  if (!words[0]) return groups
  return groups.flatMap((g) => {
    const items = g.items.filter((item) => {
      const value = `${g.label} ${item.name} ${item.model}`.toLowerCase()
      return words.every((w) => value.includes(w))
    })
    return items.length ? [{ ...g, items }] : []
  })
}

// The draft and the saved ID can describe the same active target. Never schedule them twice by accident.
export function toggleTarget(ids: string[], id: string, current?: string) {
  if (ids.includes(id)) return ids.filter((x) => x !== id)
  if (id === current && ids.includes('current')) return ids.filter((x) => x !== 'current')
  if (id === 'current' && current && ids.includes(current))
    return ids.map((x) => (x === current ? 'current' : x))
  return [...ids, id]
}
export function cleanTargets(ids: string[], current: string | undefined, lib: Library, catalog: ModelInfo[]) {
  const available = new Set(['current', ...lib.models.map((m) => m.id), ...catalog.map(dshId)])
  if (current && ids.includes('current')) available.delete(current)
  return [...new Set(ids)].filter((id) => available.has(id))
}
export function countCalls(mode: TestMode, count: number, repeat: number): number | undefined {
  if (mode === 'quick') return 1
  if (!Number.isSafeInteger(count) || count < 1) return
  if (mode === 'compare') return count >= 2 && count <= 4 ? count : undefined
  if (Number.isSafeInteger(repeat) && repeat >= 1 && count * repeat <= 100) return count * repeat
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  )
}

// All targets of one multi-run already share the same prompt and images. Only compare their call settings.
// These keys are ephemeral: they never become UI labels, persisted data, or part of a run snapshot.
function directSettings(d: Draft) {
  const { url, headers, body } = buildRequest(d)
  const { messages, system, instructions, input, ...fields } = body
  return [d.protocol, url, d.stored ? d.connectionId : undefined, headers, fields]
}
export function duplicateTarget(drafts: Draft[]) {
  const seen = new Set<string>()
  for (const d of drafts) {
    const settings = d.provider
      ? [
          d.provider,
          d.model,
          omitDefaultTemperature(d) ? undefined : d.params.temperature,
          d.params.maxTokens,
          d.params.effort,
        ]
      : directSettings(d)
    const key = canonical(settings)
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

export function setRun(runs: Runs, mode: TestMode, entry: RunSnapshot | undefined): Runs {
  return { ...runs, [mode]: entry }
}
export function skipPending(rows: Row[], id?: string) {
  return rows.map((row) =>
    (!id || row.id === id) && row.start === undefined && !row.skipped && !row.outcome
      ? { ...row, skipped: true }
      : row,
  )
}
export function manualDraft(d: Draft): Draft {
  return { ...defaults(), ...promptOnly(d), images: d.images }
}

export function targetLabels(ids: string[], groups: SourceGroup[], d: Draft, t: Translate) {
  const current = d.modelId || (d.provider ? dshId({ id: d.model, provider: d.provider }) : undefined)
  const labels = new Map(
    groups.flatMap((group) => group.items.map((m) => [m.id, `${m.name} · ${group.label}`] as const)),
  )
  const manual = [displayName(d.model), t('手填 API', 'Direct API')].filter(Boolean).join(' · ')
  return ids.map((id) => ({
    id,
    label:
      id === 'current'
        ? (current && labels.get(current)) || manual
        : (labels.get(id) ?? t('目标不可用', 'Missing target')),
  }))
}
export function selectTarget(mode: TestMode, ids: string[], id: string, current?: string) {
  const next = toggleTarget(ids, id === current && !ids.includes(id) ? 'current' : id, current)
  return next.length > (mode === 'compare' ? 4 : 100) ? ids : next
}
export function initialTargets(d: Draft) {
  return d.model.trim() && (d.provider || d.url.trim()) ? ['current'] : []
}

// Only the active mode follows a model switch. Other modes can keep the previous
// library ID, never a copy of the draft's credentials, prompts or transient settings.
export function pinCurrentTargets(
  selections: Partial<Record<TestMode, string[]>>,
  active: TestMode,
  previous: string | undefined,
  next: string | undefined,
) {
  if (!previous || previous === next) return selections
  let result = selections
  for (const mode of ['compare', 'batch'] as const) {
    const ids = selections[mode]
    if (mode === active || !ids?.includes('current')) continue
    const pinned = ids.map((id) => (id === 'current' ? previous : id))
    result = { ...result, [mode]: [...new Set(pinned)] }
  }
  return result
}

export function hasCurrentOverlap(ids: string[], current: string | undefined) {
  return !!current && ids.includes('current') && ids.includes(current)
}

interface RunSelection {
  mode: TestMode
  revision: number
  ids: string[]
  repeat: number
  parallel: number
  interval: number
  override: boolean
}
export function runSignature(
  { mode, revision, ids, repeat, parallel, interval, override }: RunSelection,
  lib: Library,
) {
  if (mode === 'quick') return String(revision)
  const models = new Map(lib.models.map((model) => [model.id, model]))
  const connections = new Map(lib.connections.map((c) => [c.id, c.recordVersion]))
  return JSON.stringify([
    revision,
    override,
    mode === 'batch' ? [repeat, parallel, interval] : null,
    ids.map((id) => {
      const m = models.get(id)
      return m ? [id, m.recordVersion, m.connectionId && connections.get(m.connectionId)] : id
    }),
  ])
}
export function startingDraft(lib: Library, en: boolean): Draft {
  const tpl = [...builtins(en), ...lib.templates].find((p) => p.id === lib.defaultTemplate)
  const draft = tpl ? { ...defaults(en), ...promptOnly(tpl) } : defaults(en)
  const model = lib.models.find((m) => m.id === lib.defaultModel)
  if (!model || (!model.provider && !lib.connections.some((c) => c.id === model.connectionId))) return draft
  return savedDraft(draft, lib, model.id)
}
export function editorIssue(
  errors: Record<string, string>,
  useDraft: boolean,
  purpose: 'request' | 'model' = 'request',
) {
  return Object.entries(errors).find(([key, message]) => {
    if (purpose === 'model' && (key === 'user' || key === 'system')) return false
    return !!message && (key !== 'parameterIssue' || useDraft)
  })
}
// Photo support is determined by the targets actually checked, not the most recently edited connection.
export function promptDraft(d: Draft, targets: string[], lib: Library, catalog: ModelInfo[]): Draft {
  if (targets.length === 1 && targets[0] === 'current') return d
  const checked = new Set(targets)
  const presets = lib.models.filter((m) => checked.has(m.id))
  const provider =
    (checked.has('current') && d.provider) ||
    presets.find((m) => m.provider)?.provider ||
    catalog.find((m) => checked.has(dshId(m)))?.provider
  const connectionIds = new Set(presets.map((m) => m.connectionId))
  const messages =
    (checked.has('current') && d.protocol === 'messages') ||
    lib.connections.some((c) => connectionIds.has(c.id) && c.protocol === 'messages')
  return { ...manualDraft(d), provider, protocol: messages ? 'messages' : 'chat' }
}
export function expandConnection(existing: boolean, separate: boolean, entered: boolean, changed: number) {
  return !existing || separate || entered || changed > 0
}
export function enterMode(old: Partial<Record<TestMode, string[]>>, mode: TestMode, d: Draft) {
  return mode === 'quick' || old[mode] !== undefined ? old : { ...old, [mode]: initialTargets(d) }
}
export function stopJob(group: AbortController, queue: Map<string, AbortController>, id: string) {
  queue.get(id)?.abort()
  // Also wake the interval timer once every remaining row has been stopped.
  if ([...queue.values()].every((ctrl) => ctrl.signal.aborted)) group.abort()
}
