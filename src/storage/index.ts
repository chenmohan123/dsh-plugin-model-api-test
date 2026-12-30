import { randomUUID } from 'node:crypto'
import { sameMetadataTarget } from '../shared/connection.ts'
import { normalizeWindows, setLocalWindow, validWindow } from '../shared/contextWindow.ts'
import { builtins } from '../shared/defaults.ts'
import { applyOrder, materializeOrder, savedGroupId } from '../shared/order.ts'
import type { Library, LibraryAction, Store } from '../shared/types.ts'
import { bind, commit, recordVersion, resolve, stale, type Pending } from './credentials.ts'
import { exportData, importData } from './exchange.ts'
import { connection, model, parse, stateSchema, template, type State } from './schema.ts'

function snapshot({ retired, ...state }: State): Library {
  const connections = state.connections.map((record) => {
    const { binding, ...c } = record
    return { ...c, hasKey: !!binding, recordVersion: recordVersion(record) }
  })
  const models = state.models.map((m) => ({ ...m, recordVersion: recordVersion(m) }))
  return structuredClone({ ...state, connections, models })
}

function upsert<T extends { id: string }>(list: T[], next: T) {
  const index = list.findIndex((row) => row.id === next.id)
  if (index === -1) list.push(next)
  else list[index] = next
}

// Freeze the old visible sequence before the first edit of a legacy library.
// Group order is independent of the current first model, even after a move or import.
function updateOrder(previous: State, state: State, action: LibraryAction) {
  if (action.op === 'reorder') {
    if (action.kind === 'models') state.modelOrder = [...action.ids]
    else state.groupOrder = [...action.ids]
  } else {
    const oldIds = new Set(previous.models.map((m) => m.id))
    const ids = state.models.map((m) => m.id)
    const added = ids.filter((id) => !oldIds.has(id))
    state.modelOrder = materializeOrder([...added, ...(previous.modelOrder ?? [])], ids)
  }

  const before = new Set(applyOrder(previous.models, previous.modelOrder).map(savedGroupId))
  const current = new Set(state.models.map(savedGroupId))
  const addedGroups = [...current].filter((id) => !before.has(id))
  const retained = (state.groupOrder ?? []).filter((id) => current.has(id) || id.startsWith('catalog:'))
  state.groupOrder = [...new Set([...addedGroups, ...retained, ...[...before].filter((id) => current.has(id))])]
}

function save(state: State, action: Extract<LibraryAction, { op: 'save' }>): Pending | undefined {
  const { draft: d, info, note } = action
  if (d.revision !== undefined && d.revision !== state.revision) throw new Error(stale)
  const oldModel = state.models.find((row) => row.id === d.modelId)
  if (d.modelId && !oldModel) throw new Error(stale)
  let connectionId, pending
  if (!d.provider) {
    const previous = state.connections.find((c) => c.id === d.connectionId)
    if (d.connectionId && !previous) throw new Error(stale)
    connectionId = previous?.id ?? `conn-${randomUUID()}`
    const name = action.connectionName?.trim() || previous?.name || URL.parse(d.url)?.host
    const next = parse(connection, { ...d, id: connectionId, name })
    pending = bind(previous, next, d, action.remember === true, action.clearKey === true)
    if (
      previous &&
      action.confirmShared !== true &&
      state.models.some((m) => m.connectionId === previous.id && m.id !== oldModel?.id) &&
      recordVersion(previous) !== recordVersion(next)
    ) {
      throw new Error(
        '请先确认共享连接的变更，或新建独立连接。 / Confirm shared changes or use a separate connection.',
      )
    }
    // The edited model gets its new metadata below. Siblings still point to the same
    // connection ID but their old server's capabilities are no longer applicable.
    if (previous && !sameMetadataTarget(previous, next)) {
      for (const m of state.models) if (m.connectionId === connectionId) delete m.info
    }
    upsert(state.connections, next)
  }
  const modelId = oldModel?.id ?? `model-${randomUUID()}`
  upsert(
    state.models,
    parse(model, {
      id: modelId,
      name: action.name?.trim() || d.model,
      connectionId,
      provider: d.provider || undefined,
      model: d.model,
      params: d.params,
      info,
      note,
    }),
  )
  return pending
}

function edit(state: State, action: LibraryAction): Pending | undefined {
  switch (action.op) {
    case 'save':
      return save(state, action)
    case 'context': {
      // Reuse the library revision guard, but never resave a live test draft or its connection.
      const saved = state.models.find((m) => m.id === action.id)
      if (!saved) throw Error(stale)
      const { context, localContext } = action
      if (
        (context !== undefined && !validWindow(context)) ||
        (localContext !== null && !validWindow(localContext))
      )
        throw Error('上下文窗口须为正整数。 / Context windows must be positive integers.')
      const info = saved.info?.id === saved.model ? normalizeWindows(saved.info) : { id: saved.model }
      saved.info = setLocalWindow(
        context === undefined ? info : { ...info, context },
        saved.model,
        localContext ?? undefined,
      )
      return
    }
    case 'import': {
      importData(state, action)
      return
    }
    case 'template': {
      const { id } = action.template
      if (id && !state.templates.some((t) => t.id === id)) throw new Error(stale)
      upsert(state.templates, parse(template, { ...action.template, id: id || `tpl-${randomUUID()}` }))
      return
    }
    case 'defaults': {
      if (action.model !== undefined && !state.models.some((m) => m.id === action.model)) throw new Error(stale)
      if (
        action.template !== undefined &&
        ![...state.templates, ...builtins(false)].some((t) => t.id === action.template)
      )
        throw new Error(stale)
      state.defaultModel = action.model
      state.defaultTemplate = action.template
      return
    }
    case 'delete': {
      const { kind, id } = action
      if (!['models', 'connections', 'templates'].includes(kind)) throw new Error(stale)
      if (kind === 'connections' && state.models.some((m) => m.connectionId === id))
        throw new Error('请先移除关联模型。')
      const index = state[kind].findIndex((item) => item.id === id)
      if (index < 0) throw new Error(stale)
      state[kind].splice(index, 1)
      if (kind === 'models' && id === state.defaultModel) delete state.defaultModel
      if (kind === 'templates' && id === state.defaultTemplate) delete state.defaultTemplate
      return
    }
    case 'reorderCatalog': {
      if (
        !Array.isArray(action.ids) ||
        new Set(action.ids).size !== action.ids.length ||
        action.ids.some((id) => typeof id !== 'string' || !id.startsWith('dsh:') || id.length > 8192)
      )
        throw new Error('DSH 模型顺序无效。')
      state.catalogOrder = [...action.ids]
      return
    }
    case 'reorder': {
      if (!Array.isArray(action.ids)) throw new Error(stale)
      if (action.kind === 'models') {
        const ids = new Set(state.models.map((m) => m.id))
        if (
          action.ids.length !== ids.size ||
          new Set(action.ids).size !== ids.size ||
          action.ids.some((id) => !ids.has(id))
        )
          throw new Error('模型顺序与当前模型库不一致，请刷新后重试。')
        return
      }
      if (
        action.kind !== 'groups' ||
        action.ids.length > 500 ||
        new Set(action.ids).size !== action.ids.length ||
        action.ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 300)
      )
        throw new Error('分组顺序无效。')
      return
    }
    default:
      throw new Error('Unsupported action')
  }
}

export async function openStore(ctx: any): Promise<Store> {
  const domain = await ctx.storageDomain.open({
    name: 'model_api_test',
    version: 1,
    tables: {},
    global: {
      schema: stateSchema,
      initial: { revision: 0, connections: [], models: [], templates: [], retired: [] },
    },
  })
  // Include the revision check and credential operations in the same queue.
  let tail = Promise.resolve()
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const result = tail.then(run)
    tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
  return {
    snapshot: () => serial(async () => snapshot(domain.global.get())),
    act: (action) =>
      serial(async () => {
        const previous: State = domain.global.get()
        if (action.revision !== previous.revision)
          throw new Error(
            action.op === 'context'
              ? '配置已更改，请重新加载模型库。 / Settings changed. Reload the library.'
              : stale,
          )
        const state = structuredClone(previous)
        const pending = edit(state, action)
        if (
          action.op === 'save' ||
          action.op === 'import' ||
          action.op === 'reorder' ||
          (action.op === 'delete' && action.kind === 'models')
        )
          updateOrder(previous, state, action)
        const next = parse(stateSchema, { ...state, revision: state.revision + 1 })
        await commit(ctx, domain, previous, next, pending)
        return snapshot(next)
      }),
    resolve: (draft) => serial(() => resolve(ctx.credentials, domain.global.get(), draft)),
    exportData: (templates) => serial(async () => exportData(domain.global.get(), templates)),
    close: () =>
      serial(async () => {
        await domain.close()
      }),
  }
}
