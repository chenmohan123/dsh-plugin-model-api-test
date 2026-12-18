import * as React from 'react'
import type { Dict, Draft, Library, LibraryAction, ModelInfo, Template, Translate } from '../shared/types.ts'
import { connectionDraft, savedDraft } from '../shared/jobs.ts'
import { builtins } from '../shared/defaults.ts'
import { promptOnly, protocols } from './state.ts'
import { SaveModel } from './SaveModel.tsx'
import { saveAddress } from './save.ts'
import { connectionLabel, displayName, modelTitle, sourceLabel } from './sources.ts'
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
export function LibraryDialog(props: Props) {
  if (props.panel === 'save') return <SaveModel {...props} />
  return <LibraryManager {...props} />
}

function LibraryManager({ t, en, panel, close, lib, d, refresh, load, template }: Props) {
  const [include, setInclude] = React.useState(false),
    [extra, setExtra] = React.useState(false)
  const [data, setData] = React.useState<Dict>(),
    [conflict, setConflict] = React.useState<'skip' | 'copy' | 'overwrite'>('skip')
  const [query, setQuery] = React.useState(''),
    [error, setError] = React.useState(''),
    [busy, setBusy] = React.useState(false)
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
      title={panel === 'manage' ? t('管理模型', 'Manage models') : t('提示词模板', 'Prompt templates')}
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
                <div className="mat-item mat-entry" key={m.id}>
                  <div className="mat-entryInfo">
                    <strong>{modelTitle(m, lib)}</strong>
                    <small className="mat-origin">{sourceLabel(m, lib)}</small>
                    {m.model !== m.name && modelTitle(m, lib) === displayName(m.name) && (
                      <small>{displayName(m.model)}</small>
                    )}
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
                        load({ ...savedDraft(d, lib, m.id), modelId: undefined, modelVersion: undefined })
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
              {t('连接与关联模型', 'Connections and models')} · {lib.connections.length}
            </h3>
            {lib.connections.map((c) => {
              const linked = lib.models.filter((m) => m.connectionId === c.id)
              const used = linked.length
              if (!matches([c.name, saveAddress(c.url), ...linked.flatMap((m) => [m.name, m.model])].join(' ')))
                return null
              return (
                <div className="mat-item mat-entry" key={c.id}>
                  <div className="mat-entryInfo">
                    <strong>{connectionLabel(c, lib)}</strong>
                    <small>
                      {protocols[c.protocol]} · {c.timeout} s ·{' '}
                      {c.hasKey
                        ? t('已保存凭据', 'Credentials saved')
                        : t('未保存凭据', 'No saved credentials')}
                    </small>
                    <code>{saveAddress(c.url)}</code>
                    {!!used && (
                      <details>
                        <summary>{t(`关联 ${used} 个模型`, `Linked models (${used})`)}</summary>
                        <div className="mat-chips">
                          {linked.map((m) => (
                            <span key={m.id}>{modelTitle(m, lib)}</span>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                  <div className="mat-actions">
                    <button
                      onClick={() => {
                        load(connectionDraft(d, lib, c))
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
