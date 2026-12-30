import type { SavedModel } from './types.ts'

export function savedGroupId(model: Pick<SavedModel, 'connectionId' | 'provider'>) {
  return model.connectionId ? `connection:${model.connectionId}` : `preset:${model.provider}`
}

// Explicit display order for saved models and sidebar groups. The stored arrays keep
// append order for backward compatibility; these helpers resolve the visible order.
export function materializeOrder(order: string[] | undefined, ids: string[]): string[] {
  const known = new Set(ids)
  const seen = new Set<string>()
  const result: string[] = []
  for (const id of order ?? []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  return result
}

export function applyOrder<T extends { id: string }>(items: T[], order: string[] | undefined): T[] {
  if (!order?.length) return items
  const index = new Map<string, number>()
  for (const [i, id] of order.entries()) if (!index.has(id)) index.set(id, i)
  return items
    .map((item, i) => ({ item, rank: index.get(item.id) ?? order.length + i }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item)
}

// Move one visible entry relative to another while IDs outside the visible subset keep their slots.
export function moveOrder(
  order: string[],
  visible: Iterable<string>,
  dragId: string,
  targetId: string,
  after: boolean,
): string[] | undefined {
  if (dragId === targetId) return
  const set = new Set(visible)
  const slots: number[] = []
  const current: string[] = []
  order.forEach((id, i) => {
    if (set.has(id)) {
      slots.push(i)
      current.push(id)
    }
  })
  const from = current.indexOf(dragId)
  if (from < 0) return
  current.splice(from, 1)
  let insert = current.indexOf(targetId)
  if (insert < 0) return
  if (after) insert++
  if (insert === from) return
  current.splice(insert, 0, dragId)
  const next = [...order]
  slots.forEach((slot, i) => (next[slot] = current[i]))
  return next
}
