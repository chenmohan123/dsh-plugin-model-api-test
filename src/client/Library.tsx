import * as React from 'react'
import type { Dict, Draft, Library, LibraryAction, ModelInfo, Template, Translate } from '../shared/types.ts'
import { maskUrl, savedDraft } from '../shared/jobs.ts'
import { builtins, defaults } from '../shared/defaults.ts'
import { configDraft, promptOnly, protocols } from './state.ts'
import { api, download } from './api.ts'
import { Modal } from './ui.tsx'

export type LibraryPanel = 'manage' | 'save' | 'templates'
interface Props {
  t: Translate
  en: boolean
  panel: LibraryPanel
  close: () => void
  lib: Library
  d: Draft
  info?: ModelInfo
  refresh: (lib: Library) => void
  load: (d: Draft) => void
  template: (template: Template) => void
}
export function LibraryDialog({ t, en, panel, close, lib, d, info, refresh, load, template }: Props) {
  const existing = lib.models.find((m) => m.id === d.modelId)
  const connection = lib.connections.find((c) => c.id === d.connectionId)
  const shared = lib.models.filter((m) => m.connectionId === connection?.id && !!connection)
  const [name, setName] = React.useState(existing?.name || d.model)
  const [connectionName, setConnectionName] = React.useState(connection?.name || host(d.url))
  const [note, setNote] = React.useState(existing?.note ?? '')
  const [remember, setRemember] = React.useState(false),
    [clearKey, setClear] = React.useState(false)
  const [copy, setCopy] = React.useState(false),
    [separate, setSeparate] = React.useState(false)
  const [include, setInclude] = React.useState(false),
    [extra, setExtra] = React.useState(false)
  const [data, setData] = React.useState<Dict>(),
    [conflict, setConflict] = React.useState<'skip' | 'copy' | 'overwrite'>('skip')
  const [query, setQuery] = React.useState(''),
    [error, setError] = React.useState(''),
    [busy, setBusy] = React.useState(false)
  const [context, setContext] = React.useState(String((info ?? existing?.info)?.context ?? ''))
  const [tpl, setTpl] = React.useState<Template>({ ...promptOnly(d), name: '', id: '' })
  const [pending, setPending] = React.useState<LibraryAction>()
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase())
  const whenFree = (fn: () => Promise<void>) => {
    if (busy) return
    setError('')
    setBusy(true)
    void fn()
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setBusy(false))
  }
  const act = (a: LibraryAction, after?: (updated: Library) => void) =>
    whenFree(async () => {
      const next = await api<Library>('library', a)
      refresh(next)
      setPending(undefined)
      after?.(next)
    })
  const pin = (id: string, isModel: boolean) => {
    const value = (s?: string) => (s === id ? undefined : id)
    act({
      op: 'defaults',
      revision: lib.revision,
      model: isModel ? value(lib.defaultModel) : lib.defaultModel,
      template: !isModel ? value(lib.defaultTemplate) : lib.defaultTemplate,
    })
  }
  const remove = (kind: 'models' | 'connections' | 'templates', id: string) =>
    setPending({ op: 'delete', kind, id, revision: lib.revision })
  const save = () => {
    if (
      !d.model.trim() ||
      (!d.provider && !d.url.trim()) ||
      !name.trim() ||
      (!d.provider && !connectionName.trim())
    ) {
      setError(t('请补全模型名称和连接信息。', 'Complete model and connection details.'))
      return
    }
    if (context && (!Number.isSafeInteger(+context) || +context <= 0)) {
      setError(t('上下文须为正整数。', 'Context must be a positive integer.'))
      return
    }
    const meta = info ?? existing?.info
    const snapshot: Draft = {
      ...configDraft(d, remember),
      modelId: copy ? undefined : d.modelId,
      connectionId: separate ? undefined : d.connectionId,
      stored: separate ? false : d.stored,
    }
    const modelInfo =
      context && Number(context) !== meta?.context
        ? { ...meta, id: d.model, context: Number(context), source: t('手填', 'Manual') }
        : meta
    act(
      {
        op: 'save',
        draft: snapshot,
        name: name.trim(),
        connectionName: connectionName.trim(),
        note,
        remember,
        clearKey: !separate && clearKey,
        revision: lib.revision,
        info: modelInfo,
      },
      (next) => {
        const m = next.models.find((x) =>
          snapshot.modelId ? x.id === snapshot.modelId : !lib.models.some((old) => old.id === x.id),
        )
        if (m) {
          const changed = savedDraft(d, next, m.id)
          if (!remember && !clearKey && !separate) {
            changed.key = d.key
            changed.headers = d.headers
          }
          load(changed)
        }
        close()
      },
    )
  }
  const importFile = async (file: File) => {
    if (file.size > 4 * 1024 * 1024) throw Error('4 MiB max')
    const obj = JSON.parse(await file.text())
    if (
      obj?.schemaVersion !== 1 ||
      !Array.isArray(obj.connections) ||
      !Array.isArray(obj.models) ||
      !Array.isArray(obj.templates ?? [])
    )
      throw Error(t('不支持的配置文件', 'Unsupported configuration file'))
    for (const kind of ['connections', 'models', 'templates'])
      for (const x of obj[kind] ?? [])
        if (!x || typeof x.name !== 'string' || typeof x.id !== 'string')
          throw Error(t('无效条目', 'Invalid record'))
    setData(obj)
  }
  const templates = [...builtins(en), ...lib.templates]
  return (
    <Modal
      title={
        panel === 'save'
          ? t('保存模型', 'Save model')
          : panel === 'manage'
            ? t('管理模型', 'Manage models')
            : t('提示词模板', 'Prompt templates')
      }
      close={close}
      t={t}
    >
      {error && (
        <div className="mat-error" role="alert">
          {error}{' '}
          <button
            disabled={busy}
            onClick={() =>
              whenFree(async () => {
                refresh(await api<Library>('library'))
                close()
              })
            }
          >
            {t('重新加载配置', 'Reload library')}
          </button>
        </div>
      )}
      {pending && (
        <div className="mat-confirm">
          <p>
            {pending.op === 'delete'
              ? t('确认删除所选记录？此操作无法撤销。', 'Delete this record? This cannot be undone.')
              : t(
                  '导入时将覆盖冲突记录，可能需要重新绑定密钥。',
                  'Overwrite conflicts? Credentials may need to be reconnected.',
                )}
          </p>
          <div className="mat-actions">
            <button onClick={() => setPending(undefined)}>{t('取消', 'Cancel')}</button>
            <button disabled={busy} className="primary" onClick={() => act(pending, () => setData(undefined))}>
              {t('确认', 'Confirm')}
            </button>
          </div>
        </div>
      )}
      <fieldset className="mat-stack" disabled={busy || !!pending}>
        {panel === 'save' && (
          <>
            <small>
              {d.provider || protocols[d.protocol]} · {d.model || '—'} · {maskUrl(d.url)}
            </small>
            <label>
              {t('显示名称', 'Display name')}
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            {!d.provider && (
              <label>
                {t('连接名称', 'Connection name')}
                <input value={connectionName} onChange={(e) => setConnectionName(e.target.value)} />
              </label>
            )}
            <label>
              {t('上下文窗口（选填）', 'Context window (optional)')}
              <input type="number" min="1" value={context} onChange={(e) => setContext(e.target.value)} />
            </label>
            <label>
              {t('备注', 'Note')}
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {existing && (
              <label>
                <input
                  type="checkbox"
                  checked={copy}
                  onChange={(e) => {
                    setCopy(e.target.checked)
                    setName(e.target.checked ? existing.name + t(' 副本', ' copy') : existing.name)
                  }}
                />
                {t('另存为新模型', 'Save as a new model')}
              </label>
            )}
            {connection && (
              <label>
                <input
                  type="checkbox"
                  checked={separate}
                  onChange={(e) => {
                    setSeparate(e.target.checked)
                    setConnectionName(connection.name + (e.target.checked ? t(' 副本', ' copy') : ''))
                  }}
                />
                {t(
                  '新建独立连接（不复制已保存凭据）',
                  'Create a separate connection without saved credentials',
                )}
              </label>
            )}
            {!separate && shared.length > 0 && (
              <small>
                {t(
                  `修改连接会影响 ${shared.length} 个模型`,
                  `Changes to the shared connection affect ${shared.length} model(s)`,
                )}{' '}
                · {shared.map((m) => m.name).join(', ')}
              </small>
            )}
            {!d.provider && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => {
                      setRemember(e.target.checked)
                      setClear(false)
                    }}
                  />
                  {t('记住本次输入的密钥和敏感请求头', 'Remember the entered API key and private headers')}
                </label>
                {connection?.hasKey && !separate && (
                  <label>
                    <input
                      type="checkbox"
                      checked={clearKey}
                      onChange={(e) => {
                        setClear(e.target.checked)
                        setRemember(false)
                      }}
                    />
                    {t('清除原连接已保存的凭据', 'Clear saved credentials for this connection')}
                  </label>
                )}
              </>
            )}
            <small>
              {t(
                '仅保存连接和参数。提示词、图片、原始请求和回答不会保存。',
                'Saves the connection and parameters only. Prompts, images, raw requests and replies are excluded.',
              )}
            </small>
            <button className="primary" onClick={save}>
              {t('保存', 'Save')}
            </button>
          </>
        )}
        {panel === 'manage' && (
          <>
            <input
              type="search"
              autoFocus
              placeholder={t('搜索模型、连接或备注', 'Find models, connections or notes')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <h3>
              {t('已保存模型', 'Saved models')} · {lib.models.length}
            </h3>
            {!lib.models.length && (
              <small>
                {t(
                  '填好快速测试信息后，点「保存模型」即可添加。',
                  'Use Save model after filling in a quick test.',
                )}
              </small>
            )}
            {lib.models.map((m) => {
              const c = lib.connections.find((c) => c.id === m.connectionId)
              if (!matches([m.name, m.model, m.note, c?.name, m.provider].join(' '))) return null
              return (
                <div className="mat-item" key={m.id}>
                  <div className="mat-clip">
                    <strong>{m.name}</strong>
                    <small>
                      {m.model} · {m.provider || c?.name}
                    </small>
                    {m.note && <small>{m.note}</small>}
                  </div>
                  <div className="mat-actions">
                    <button
                      onClick={() => {
                        load(savedDraft(d, lib, m.id))
                        close()
                      }}
                    >
                      {t('使用 / 编辑', 'Use / edit')}
                    </button>
                    <button
                      onClick={() => {
                        load({ ...savedDraft(d, lib, m.id), modelId: undefined })
                        close()
                      }}
                    >
                      {t('复制', 'Duplicate')}
                    </button>
                    <button aria-pressed={lib.defaultModel === m.id} onClick={() => pin(m.id, true)}>
                      {lib.defaultModel === m.id ? t('已默认', 'Default') : t('设为默认', 'Set default')}
                    </button>
                    <button onClick={() => remove('models', m.id)}>{t('删除', 'Delete')}</button>
                  </div>
                </div>
              )
            })}
            <h3>
              {t('共享连接', 'Connections')} · {lib.connections.length}
            </h3>
            {lib.connections
              .filter((c) => matches(c.name + c.url))
              .map((c) => {
                const used = lib.models.filter((m) => m.connectionId === c.id).length
                return (
                  <div className="mat-item" key={c.id}>
                    <div className="mat-clip">
                      <strong>
                        {c.name} · {used} {t('个模型', 'models')}
                      </strong>
                      <small>{maskUrl(c.url)}</small>
                    </div>
                    <div className="mat-actions">
                      <button
                        onClick={() => {
                          load({
                            ...defaults(),
                            ...c,
                            ...promptOnly(d),
                            images: d.images,
                            connectionId: c.id,
                            revision: lib.revision,
                            stored: c.hasKey,
                          })
                          close()
                        }}
                      >
                        {t('添加模型', 'Add model')}
                      </button>
                      <button
                        disabled={!!used}
                        title={used ? t('先删除或迁移关联模型', 'Remove associated models first') : ''}
                        onClick={() => remove('connections', c.id)}
                      >
                        {t('删除', 'Delete')}
                      </button>
                    </div>
                  </div>
                )
              })}
            <details open={extra} onToggle={(e) => setExtra(e.currentTarget.open)}>
              <summary>{t('导入 / 导出', 'Import / export')}</summary>
              <div className="mat-stack">
                <small>
                  {t(
                    '密钥和已识别的敏感头不会导出。分享前请检查自定义字段、备注与模板。',
                    'Known credentials are excluded. Review custom fields, notes and templates before sharing.',
                  )}
                </small>
                <label>
                  <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
                  {t('导出时包含我的模板', 'Include my templates')}
                </label>
                <button
                  onClick={() => whenFree(async () => download(await api('export', { templates: include })))}
                >
                  {t('导出脱敏配置 JSON', 'Export sanitized configuration')}
                </button>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) whenFree(() => importFile(f))
                    e.target.value = ''
                  }}
                />
                {data && (
                  <>
                    {(['connections', 'models', 'templates'] as const).map((k) => {
                      const items: Dict[] = data[k] ?? []
                      const conflicts = items.filter((x) =>
                        lib[k].some((y) => x.name === y.name || x.id === y.id),
                      )
                      return (
                        <small key={k}>
                          {k} · {items.length} / {t('冲突', 'conflicts')} {conflicts.length}{' '}
                          {conflicts.map((x) => x.name).join(', ')}
                        </small>
                      )
                    })}
                    <select value={conflict} onChange={(e) => setConflict(e.target.value as typeof conflict)}>
                      <option value="skip">{t('跳过冲突', 'Skip conflicts')}</option>
                      <option value="copy">{t('另存副本', 'Create copies')}</option>
                      <option value="overwrite">{t('覆盖冲突', 'Overwrite')}</option>
                    </select>
                    <button
                      onClick={() => {
                        const a: LibraryAction = { op: 'import', revision: lib.revision, data, conflict }
                        if (conflict === 'overwrite') setPending(a)
                        else act(a, () => setData(undefined))
                      }}
                    >
                      {t('导入', 'Import')}
                    </button>
                  </>
                )}
              </div>
            </details>
          </>
        )}
        {panel === 'templates' && (
          <>
            {templates.map((p) => (
              <div className="mat-item" key={p.id}>
                <div className="mat-clip">
                  <strong>{p.name}</strong>
                  <small>{p.user}</small>
                </div>
                <div className="mat-actions">
                  <button
                    onClick={() => {
                      template(p)
                      close()
                    }}
                  >
                    {t('使用', 'Use')}
                  </button>
                  <button onClick={() => pin(p.id, false)} aria-pressed={p.id === lib.defaultTemplate}>
                    {p.id === lib.defaultTemplate ? t('已默认', 'Default') : t('设为默认', 'Set default')}
                  </button>
                  <button onClick={() => setTpl({ ...p, id: '', name: p.name + t(' 副本', ' copy') })}>
                    {t('复制', 'Duplicate')}
                  </button>
                  {!p.id.startsWith('builtin-') && (
                    <>
                      <button onClick={() => setTpl(p)}>{t('编辑', 'Edit')}</button>
                      <button onClick={() => remove('templates', p.id)}>{t('删除', 'Delete')}</button>
                    </>
                  )}
                </div>
              </div>
            ))}
            <h3>{tpl.id ? t('编辑模板', 'Edit template') : t('保存为模板', 'Save as template')}</h3>
            <input
              value={tpl.name}
              placeholder={t('模板名称', 'Template name')}
              onChange={(e) => setTpl({ ...tpl, name: e.target.value })}
            />
            {(['system', 'user'] as const).map((k) => (
              <label key={k}>
                {k === 'user' ? t('用户提示词', 'User prompt') : t('系统提示词', 'System prompt')} ·{' '}
                {tpl[`${k}Mode`]}
                <textarea rows={2} value={tpl[k]} onChange={(e) => setTpl({ ...tpl, [k]: e.target.value })} />
              </label>
            ))}
            <button
              disabled={!tpl.name.trim()}
              onClick={() => act({ op: 'template', template: tpl, revision: lib.revision }, close)}
            >
              {t('保存模板', 'Save template')}
            </button>
          </>
        )}
      </fieldset>
    </Modal>
  )
}
function host(url: string) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}
