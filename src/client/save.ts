import {
  changedSettings,
  connectionTarget,
  sameMetadataTarget,
  savedUrl,
  type ConnectionField,
} from '../shared/connection.ts'
import { privateHeader } from '../shared/credentials.ts'
import { maskUrl, savedDraft } from '../shared/jobs.ts'
import type {
  Connection,
  Draft,
  Library,
  LibraryAction,
  ModelInfo,
  SavedConnection,
  Translate,
} from '../shared/types.ts'
import { configDraft, protocols } from './state.ts'
import { setLocalWindow } from '../shared/contextWindow.ts'
import { parseWindowInput } from './contextWindow.ts'
import { savedMetadata } from './overlays.ts'
import { displayName, modelTitle } from './sources.ts'

export type SaveAction = Extract<LibraryAction, { op: 'save' }>
export function draftAfterSave(d: Draft, next: Library, id: string, action: SaveAction) {
  const saved = savedDraft(d, next, id)
  // Only restore explicit draft input for the destination just saved. Never copy a stored binding.
  if (
    action.remember ||
    action.clearKey ||
    d.provider ||
    saved.provider ||
    saved.model !== d.model.trim() ||
    (action.draft.modelId && action.draft.modelId !== id) ||
    (action.draft.connectionId && action.draft.connectionId !== saved.connectionId) ||
    !sameMetadataTarget(configDraft(d, false), saved)
  )
    return saved
  return { ...saved, key: d.key, headers: d.headers }
}

export interface SaveFields {
  name: string
  connectionName: string
  note: string
  context: string
  copy: boolean
  separate: boolean
  credential: 'keep' | 'remember' | 'clear'
}
export type Change = 'name' | ConnectionField | 'credentials'
type CredentialChange = 'none' | 'keep' | 'add' | 'replace' | 'clear' | 'detach'
export interface Impact {
  changed: Change[]
  others: { id: string; name: string }[]
  credential: CredentialChange
  canKeep: boolean
  resetsMetadata: boolean
  confirm: boolean
}

interface ChangeRow {
  field: Change
  label: string
  before?: string
  after: string
}

export function changeRows(
  previous: SavedConnection,
  { action, impact }: { action: SaveAction; impact: Impact },
  t: Translate,
  d = action.draft,
): ChangeRow[] {
  const auto = t('自动', 'Auto')
  const labels: Record<Change, string> = {
    name: t('连接名称', 'Connection name'),
    protocol: t('协议', 'Protocol'),
    url: t('接口地址', 'Endpoint'),
    listUrl: t('模型列表地址', 'Model list URL'),
    auth: t('认证方式', 'Authentication'),
    exact: t('调用路径', 'Request path'),
    version: 'Anthropic version',
    dashMode: t('百炼模式', 'DashScope mode'),
    timeout: t('超时', 'Timeout'),
    headers: t('自定义请求头', 'Custom headers'),
    credentials: t('已保存凭据', 'Saved credentials'),
  }
  const credential = {
    clear: t('清除密钥和敏感请求头', 'Remove key and private headers'),
    detach: t('目标已更改，原凭据将被清除', 'Target changed. Previous credentials will be removed.'),
    replace: t('用本次输入替换原凭据', 'Replace with the entered credentials'),
    add: t('保存本次输入的凭据', 'Save the entered credentials'),
    keep: t('保留', 'Keep'),
    none: t('未保存', 'None'),
  }
  function format(field: ConnectionField, c: Connection) {
    switch (field) {
      case 'protocol':
        return protocols[c.protocol]
      case 'url':
        return saveAddress(c.url, d) || '—'
      case 'listUrl':
        return c.listUrl ? saveAddress(c.listUrl, d) || '—' : auto
      case 'timeout':
        return `${c.timeout} s`
      case 'auth':
        return { auto, none: t('不使用密钥', 'No key'), bearer: 'Bearer', 'x-api-key': 'x-api-key' }[
          c.auth ?? 'auto'
        ]
      case 'exact':
        return c.exact ? t('完整地址', 'Exact URL') : t('自动拼接', 'Append path')
      case 'version':
        return c.version ? displayName(c.version) : t('默认', 'Default')
      case 'dashMode':
        return { auto, text: t('文本', 'Text'), multimodal: t('多模态', 'Multimodal') }[c.dashMode ?? 'auto']
      case 'headers':
        return t('已修改，值已隐藏', 'Changed, values hidden')
    }
  }
  return impact.changed.map((field) => {
    const row = { field, label: labels[field] }
    if (field === 'credentials') return { ...row, after: credential[impact.credential] }
    if (field === 'name')
      return { ...row, before: displayName(previous.name), after: displayName(action.connectionName ?? '') }
    if (field === 'headers') return { ...row, after: format(field, d) }
    const before = format(field, previous)
    const after = format(field, d)
    return before === after
      ? { ...row, after: t('已更改（部分内容已隐藏）', 'Changed (some details hidden)') }
      : { ...row, before, after }
  })
}

export function hasEnteredCredentials(d: Draft) {
  return (
    !!d.key.trim() ||
    Object.entries(d.headers).some(([key, value]) => !!value.trim() && privateHeader(key, value))
  )
}

// The default belongs to a new connection, not to a new model on a shared connection.
export function credentialControl(
  d: Draft,
  separate: boolean,
  rememberNew = true,
  existing: SaveFields['credential'] = 'keep',
): { entered: boolean; newConnection: boolean; credential: SaveFields['credential'] } {
  const entered = !d.provider && hasEnteredCredentials(d)
  const newConnection = !d.connectionId || separate
  let credential: SaveFields['credential'] = 'keep'
  if (!newConnection && !d.provider && existing === 'clear') credential = 'clear'
  else if (entered && (newConnection ? rememberNew : existing === 'remember')) credential = 'remember'
  return { entered, newConnection, credential }
}

export function saveAddress(value: string, d?: Draft) {
  const stored = savedUrl(value)
  if (!stored) return ''
  const secrets = d
    ? [
        d.key.trim(),
        ...Object.values(d.headers).map((v) => v.replace(/^(?:bearer|basic)\s+/i, '').trim()),
      ].filter(Boolean)
    : []
  const url = new URL(maskUrl(stored, secrets))
  for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, 'REDACTED')
  return url.href
}

export function prepareSave(
  lib: Library,
  d: Draft,
  fields: SaveFields,
  info?: ModelInfo,
): { action: SaveAction; impact: Impact } {
  const existing = lib.models.find((m) => m.id === d.modelId)
  const previous =
    !fields.separate && !d.provider ? lib.connections.find((c) => c.id === d.connectionId) : undefined
  const remember = !d.provider && fields.credential === 'remember' && hasEnteredCredentials(d)
  const clearKey = !!previous?.hasKey && fields.credential === 'clear'
  const draft = configDraft(d, remember)
  if (fields.copy) {
    draft.modelId = undefined
    draft.modelVersion = undefined
  }
  if (fields.separate || d.provider) {
    draft.connectionId = undefined
    draft.connectionVersion = undefined
    draft.stored = false
  }
  const meta = info ?? savedMetadata(d, lib)
  const context = parseWindowInput(fields.context)
  const metadata = context === null ? meta : setLocalWindow(meta, d.model.trim(), context)
  const action: SaveAction = {
    op: 'save',
    revision: lib.revision,
    draft,
    name: fields.name.trim(),
    note: fields.note === '' && existing?.note === undefined ? undefined : fields.note,
    connectionName: d.provider ? undefined : fields.connectionName.trim(),
    info: metadata,
    remember,
    clearKey,
  }

  const changed: Change[] = []
  let credential: CredentialChange = remember ? 'add' : 'none'
  let canKeep = false
  let resetsMetadata = false
  if (previous) {
    // Use only fields that survive storage. Never put either set of header values in the summary.
    const next = {
      ...draft,
      url: savedUrl(draft.url) ?? draft.url,
      listUrl: draft.listUrl ? (savedUrl(draft.listUrl) ?? draft.listUrl) : undefined,
      headers: Object.fromEntries(
        Object.entries(draft.headers).filter(([k, v]) => !privateHeader(k, v, draft.key.trim())),
      ),
    }
    if (previous.name !== action.connectionName) changed.push('name')
    changed.push(...changedSettings(previous, next))
    resetsMetadata =
      !sameMetadataTarget(previous, next) &&
      lib.models.some((m) => m.connectionId === previous.id && m.id !== draft.modelId && !!m.info)
    if (previous.hasKey) {
      canKeep = connectionTarget(previous) === connectionTarget(next)
      if (clearKey) credential = 'clear'
      else if (remember) credential = 'replace'
      else credential = canKeep ? 'keep' : 'detach'
    }
    if (credential !== 'none' && credential !== 'keep') changed.push('credentials')
  }
  const others = previous
    ? lib.models
        .filter((m) => m.connectionId === previous.id && m.id !== draft.modelId)
        .map((m) => ({ id: m.id, name: modelTitle(m, lib) }))
    : []
  return {
    action,
    impact: {
      changed,
      others,
      credential,
      canKeep,
      resetsMetadata,
      confirm:
        credential === 'clear' ||
        credential === 'detach' ||
        (!!others.length && changed.some((field) => field !== 'name')),
    },
  }
}
