import type { ModelInfo } from './types.ts'

export function validWindow(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

// Old saves used a translated source or a flag for the single, editable value.
// Never infer a server limit from one of those records or modify the original snapshot.
export function normalizeWindows(info: ModelInfo): ModelInfo {
  const manual = info.source === '手填' || info.source?.toLowerCase() === 'manual'
  if (!manual && info.manualContext === undefined && (info.context === undefined || validWindow(info.context)))
    return info
  const next = { ...info }
  if (info.manualContext ?? manual) {
    if (validWindow(info.context)) next.localContext ??= info.context
    delete next.context
  }
  if (!validWindow(next.context)) delete next.context
  if (manual) delete next.source
  delete next.manualContext
  return next
}

export function hasModelDetails(info: ModelInfo) {
  return Object.entries(info).some(([field, value]) => {
    if (['id', 'source', 'provider', 'manualContext'].includes(field)) return false
    if (field === 'name' && value === info.id) return false
    if (Array.isArray(value)) return value.some((v) => v.trim())
    return typeof value === 'string' ? !!value.trim() : value != null
  })
}

// Only this operation changes the local preference. Clearing it preserves the server window.
export function setLocalWindow(info: ModelInfo | undefined, id: string, local?: number): ModelInfo | undefined {
  const next: ModelInfo = info?.id === id ? { ...normalizeWindows(info) } : { id }
  if (local === undefined) delete next.localContext
  else next.localContext = local
  return hasModelDetails(next) ? next : undefined
}
