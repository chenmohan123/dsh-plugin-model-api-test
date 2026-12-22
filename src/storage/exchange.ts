import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { sameMetadataTarget } from '../shared/connection.ts'
import type { LibraryAction } from '../shared/types.ts'
import { connection, model, parse, template, type State } from './schema.ts'

// The same projection filters both directions. Local-only bindings, preferences
// and revision data are deliberately absent from the portable representation.
const format = z.object({
  schemaVersion: z.literal(1),
  connections: z.array(connection),
  models: z.array(model),
  templates: z.array(template).optional(),
})

export function exportData(state: State, templates: boolean) {
  return parse(format, {
    schemaVersion: 1,
    connections: state.connections,
    models: state.models,
    ...(templates === true ? { templates: state.templates } : {}),
  })
}

type Import = Extract<LibraryAction, { op: 'import' }>
type Named = { id: string; name: string }

function merge<T extends Named>(current: T[], incoming: T[], prefix: string, conflict: Import['conflict']) {
  const byId = new Map(current.map((item, index) => [item.id, index]))
  const byName = new Map<string, number>()
  current.forEach((item, index) => byName.set(item.name, byName.has(item.name) ? -1 : index))
  const names = new Set(byName.keys())
  const mapped = new Map<string, string>()
  const replaced = new Set<number>()
  for (const source of incoming) {
    let name = source.name
    const match = byId.get(source.id) ?? byName.get(name)
    if (match !== undefined && conflict === 'skip') continue
    if (match !== undefined && conflict === 'overwrite') {
      if (match < 0 || replaced.has(match)) throw new Error('多个同名记录无法确定覆盖目标，请另存副本。')
      replaced.add(match)
      const id = current[match].id
      current[match] = { ...source, id }
      mapped.set(source.id, id)
    } else {
      const id = `${prefix}-${randomUUID()}`
      if (match !== undefined || names.has(name)) {
        let suffix = 2
        do {
          name = `${source.name} (${suffix++})`
        } while (names.has(name))
      }
      names.add(name)
      current.push({ ...source, name, id })
      mapped.set(source.id, id)
    }
  }
  return mapped
}

export function importData(state: State, { data, conflict }: Import) {
  if (!['skip', 'copy', 'overwrite'].includes(conflict)) throw new Error('请指定导入冲突处理方式。')
  const input = parse(format, data, '配置文件无效，请检查 schemaVersion、连接、模型和模板。')
  for (const group of [input.connections, input.models, input.templates ?? []]) {
    if (new Set(group.map((row) => row.id)).size !== group.length) throw new Error('配置文件包含重复 ID。')
  }
  const included = new Set(input.connections.map((c) => c.id))
  const previous = new Map(state.connections.map((c) => [c.id, c]))
  const mapped = merge(state.connections, input.connections, 'conn', conflict)
  if (conflict === 'overwrite') {
    const changed = new Set<string>()
    for (const c of state.connections) {
      const old = previous.get(c.id)
      if (old && old !== c && !sameMetadataTarget(old, c)) changed.add(c.id)
    }
    // Invalidate only old records. The following merge supplies the imported models' own metadata.
    for (const m of state.models) if (m.connectionId && changed.has(m.connectionId)) delete m.info
  }
  const models = input.models.flatMap((m) => {
    if (!m.connectionId) return [m]
    // A skipped connection must never silently redirect an imported model to a
    // local authenticated connection, even if the original IDs happen to match.
    if (!included.has(m.connectionId)) throw new Error('配置文件缺少模型引用的连接。')
    const connectionId = mapped.get(m.connectionId)
    return connectionId ? [{ ...m, connectionId }] : []
  })
  merge(state.models, models, 'model', conflict)
  merge(state.templates, input.templates ?? [], 'tpl', conflict)
}
