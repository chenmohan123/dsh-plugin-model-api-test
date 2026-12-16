import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Connection, Draft } from '../shared/types.ts'
import { headers, parse, privateHeader, type State, type StoredConnection } from './schema.ts'

export const stale = '配置已更改或不存在，请刷新后重新选择。'
const unavailable = '已保存的凭据无效或已失效，请重新绑定。'
const payload = z.object({
  connectionId: z.string(),
  target: z.string(),
  key: z.string().regex(/^[^\r\n\0]*$/),
  headers,
})
export type Pending = { id: string; value: z.infer<typeof payload> }

// Hash the Host's stored record, including the random binding ID on connections. Never send the ID itself.
export function recordVersion(record: StoredConnection | State['models'][number]): string {
  return createHash('sha256').update(JSON.stringify(record)).digest('base64url')
}

// Compare the complete user-selected target, including the separate list endpoint.
function target(c: Connection): string {
  return JSON.stringify([
    c.protocol,
    c.url,
    c.listUrl || '',
    c.auth ?? 'auto',
    c.exact ?? false,
    c.version ?? '',
    c.dashMode ?? 'auto',
  ])
}

export function bind(
  previous: StoredConnection | undefined,
  next: StoredConnection,
  draft: Draft,
  remember: boolean,
  clear: boolean,
): Pending | undefined {
  if (typeof draft.key !== 'string') throw new Error('密钥格式无效。')
  const key = draft.key.trim()
  const privateHeaders = Object.fromEntries(
    Object.entries(draft.headers).filter(([name, value]) => privateHeader(name, value, key)),
  )
  for (const name of Object.keys(privateHeaders)) delete next.headers[name]
  if (clear) return
  if (remember && (key || Object.keys(privateHeaders).length)) {
    const value = parse(payload, { connectionId: next.id, target: target(next), key, headers: privateHeaders })
    next.binding = `cred-${randomUUID()}`
    return { id: next.binding, value }
  }
  if (previous?.binding && target(previous) === target(next)) next.binding = previous.binding
}

export async function resolve(credentials: any, state: State, draft: Draft): Promise<Draft> {
  if (!draft.modelId && !draft.connectionId) return draft
  const legacy = draft.modelVersion === undefined && draft.connectionVersion === undefined
  if (legacy && draft.revision !== state.revision) throw new Error(stale)
  if (draft.modelId) {
    const saved = state.models.find((item) => item.id === draft.modelId)
    if (
      !saved ||
      (!legacy && draft.modelVersion !== recordVersion(saved)) ||
      saved.model !== draft.model ||
      saved.provider !== draft.provider ||
      saved.connectionId !== draft.connectionId
    ) {
      throw new Error(stale)
    }
  }
  if (!draft.connectionId) return draft
  const c = state.connections.find((item) => item.id === draft.connectionId)
  if (!c || draft.provider || (!legacy && draft.connectionVersion !== recordVersion(c))) throw new Error(stale)
  if (draft.stored !== true) return draft
  if (!c.binding || target(c) !== target(draft)) throw new Error(unavailable)
  if (draft.key) return draft
  let record
  try {
    record = await credentials.readRecord(`model-api-test/${c.binding}`)
  } catch {
    throw new Error(unavailable)
  }
  const value = parse(payload, record?.kind === 'grant' ? record.payload : undefined, unavailable)
  if (value.connectionId !== c.id || value.target !== target(c)) throw new Error(unavailable)
  return { ...draft, key: value.key, headers: { ...value.headers, ...draft.headers } }
}

// Credentials and domain writes have separate commit points. Give each rotation
// a fresh ID so a failed save cannot replace the working credential in place.
export async function commit(ctx: any, domain: any, previous: State, next: State, pending?: Pending) {
  const credentials = ctx.credentials
  if (pending) {
    try {
      await credentials.modifyRecord(`model-api-test/${pending.id}`, async (current: unknown) => {
        if (current !== undefined) throw new Error('Duplicate credential ID')
        return { kind: 'grant', payload: pending.value }
      })
    } catch {
      throw new Error('凭据写入失败，原配置保持不变。')
    }
  }
  // A durable cleanup list makes deletion retryable after shutdown or a locked store.
  const retained = new Set(next.connections.map((c) => c.binding))
  const retired = new Set(previous.retired)
  for (const { binding } of previous.connections) if (binding && !retained.has(binding)) retired.add(binding)
  next.retired = [...retired].filter((id) => !retained.has(id))
  try {
    await domain.global.set(next)
  } catch (error) {
    if ((error as { code?: string })?.code === 'unknown-state') {
      throw new Error('无法确认配置是否写入，请重启插件并核对凭据。')
    }
    if (pending) {
      try {
        await credentials.deleteRecord(`model-api-test/${pending.id}`)
      } catch {
        throw new Error('配置写入失败，新凭据未能清除，请检查 DSH 凭据。')
      }
    }
    throw new Error('配置写入失败，原配置保持不变。')
  }
  if (!next.retired.length) return
  try {
    for (const id of next.retired) await credentials.deleteRecord(`model-api-test/${id}`)
    await domain.global.set({ ...next, retired: [] })
  } catch {
    throw new Error('配置已保存，旧凭据清理未完成，请刷新。下次保存将重试。')
  }
}
