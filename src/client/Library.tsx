import * as React from 'react'
import type {
  Dict,
  Draft,
  Library,
  LibraryAction,
  Mode,
  ModelInfo,
  Template,
  Translate,
} from '../shared/types.ts'
import { connectionDraft } from '../shared/jobs.ts'
import { TextEditor, usePromptSyntax } from '../editor/TextEditor.tsx'
import { promptIssue } from '../editor/json.ts'
import { protocols } from './state.ts'
import { templateDraft, templateGroups } from './prompts.ts'
import { SaveModel } from './SaveModel.tsx'
import { Glyph } from './Console.tsx'
import { defaultPreference, modelAction, removalLabel, savedTarget } from './overlays.ts'
import { contextBadge, type ContextBadge } from './contextWindow.ts'
import { saveAddress } from './save.ts'
import { connectionLabel, displayName, modelTitle, sourceLabel } from './sources.ts'
import { api, download } from './api.ts'
import { Modal } from './ui.tsx'

export type LibraryPanel = 'manage' | 'save' | 'templates' | 'save-template'
interface Props {
  t: Translate
  en: boolean
  panel: LibraryPanel
  close: () => void
  lib: Library
  d: Draft
  info?: ModelInfo
  activeCapacity?: ContextBadge
  refresh: (lib: Library, editedId?: string) => void
  load: (d: Draft) => void
  template: (template: Template) => void
  onTemplateSaved: (name: string) => void
}
export function LibraryDialog(props: Props) {
  if (props.panel === 'save') return <SaveModel {...props} />
  return <LibraryManager {...props} />
}

function RowActions({
  t,
  name,
  use,
  edit,
  duplicate,
  remove,
  favorite,
  pin,
}: {
  t: Translate
  name: string
  use: () => void
  edit?: () => void
  duplicate: () => void
  remove?: () => void
  favorite: boolean
  pin: React.MouseEventHandler<HTMLButtonElement>
}) {
  const id = React.useId()
  const trigger = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  const star = favorite ? t('取消默认', 'Clear default') : t('设为默认', 'Set default')
  const more = t('更多操作', 'More actions')
  const dismiss = () => {
    menu.current?.hidePopover()
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <div className="mat-actions mat-rowActions" role="group" aria-label={name}>
      <button onClick={use}>{t('使用', 'Use')}</button>
      {edit && (
        <button data-action="edit" onClick={edit}>
          {t('编辑', 'Edit')}
        </button>
      )}
      <button
        className="mat-iconBtn mat-star"
        aria-pressed={favorite}
        title={star}
        aria-label={`${star} · ${name}`}
        onClick={pin}
      >
        <Glyph name="star" size={17} />
      </button>
      {remove ? (
        <>
          <button
            ref={trigger}
            className="mat-iconBtn mat-more"
            aria-haspopup="menu"
            aria-label={`${more} · ${name}`}
            title={more}
            popoverTarget={id}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                e.currentTarget.click()
              }
            }}
          >
            <Glyph name="more" size={18} />
          </button>
          <div
            id={id}
            ref={menu}
            role="menu"
            aria-label={name}
            className="mat-moreMenu"
            popover="auto"
            onToggle={(e) => {
              if (e.newState === 'open') e.currentTarget.querySelector('button')?.focus({ preventScroll: true })
            }}
            onBlur={(e) => {
              if (e.relatedTarget !== trigger.current && !e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.hidePopover()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                dismiss()
                return
              }
              const items = Array.from(e.currentTarget.querySelectorAll('button'))
              const index = items.indexOf(e.target as HTMLButtonElement)
              if (e.key === 'Home' || e.key === 'End' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const next =
                  e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? items.length - 1
                      : (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
                items[next].focus()
              }
            }}
          >
            <button
              role="menuitem"
              onClick={() => {
                dismiss()
                duplicate()
              }}
            >
              <Glyph name="duplicate" size={15} />
              {t('复制', 'Duplicate')}
            </button>
            <button
              role="menuitem"
              className="mat-delete"
              onClick={() => {
                dismiss()
                remove()
              }}
            >
              <Glyph name="trash" size={15} />
              {t('删除', 'Delete')}
            </button>
          </div>
        </>
      ) : (
        <button onClick={duplicate}>{t('复制', 'Duplicate')}</button>
      )}
    </div>
  )
}

function TemplateEditor({
  initial,
  save,
  cancel,
  t,
}: {
  initial: Template
  save: (value: Template) => void
  cancel: () => void
  t: Translate
}) {
  const [tpl, setTpl] = React.useState(initial)
  const [submitted, setSubmitted] = React.useState(false)
  const userError = usePromptSyntax(tpl.user, t, tpl.userMode === 'json')
  const systemError = usePromptSyntax(tpl.system, t, tpl.systemMode === 'json')
  const issue = submitted ? promptIssue(tpl, t) : undefined
  const name = t('模板名称', 'Template name')
  return (
    <>
      <label>
        {name}
        <input autoFocus value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} />
      </label>
      {(['user', 'system'] as const).map((field) => {
        const mode = tpl[`${field}Mode`]
        const label = field === 'user' ? t('用户提示词', 'User prompt') : t('系统提示词', 'System prompt')
        return (
          <TextEditor
            key={field}
            field={field}
            mode={mode}
            t={t}
            label={`${label} · ${mode === 'json' ? 'JSON' : t('文本', 'Text')}`}
            rows={field === 'user' ? 4 : 2}
            text={tpl[field]}
            error={issue?.field === field ? issue.message : field === 'user' ? userError : systemError}
            change={(value) => {
              setSubmitted(false)
              setTpl({ ...tpl, [field]: value })
            }}
          />
        )
      })}
      <div className="mat-actions mat-end">
        <button onClick={cancel}>{t('取消', 'Cancel')}</button>
        <button
          className="primary"
          disabled={!tpl.name.trim()}
          onClick={() => {
            if (promptIssue(tpl, t)) {
              setSubmitted(true)
              return
            }
            save({ ...tpl, name: tpl.name.trim() })
          }}
        >
          {t('保存模板', 'Save template')}
        </button>
      </div>
    </>
  )
}

function LibraryManager({
  t,
  en,
  panel,
  close,
  lib,
  d,
  info,
  activeCapacity,
  refresh,
  load,
  template,
  onTemplateSaved,
}: Props) {
  const active = savedTarget(d, lib)
  const [include, setInclude] = React.useState(false)
  const [data, setData] = React.useState<Dict>(),
    [conflict, setConflict] = React.useState<'skip' | 'copy' | 'overwrite'>('skip')
  const [query, setQuery] = React.useState(''),
    [error, setError] = React.useState(''),
    [busy, setBusy] = React.useState(false)
  const [tpl, setTpl] = React.useState<Template | undefined>(() =>
    panel === 'save-template' ? templateDraft(d) : undefined,
  )
  const [filter, setFilter] = React.useState<'all' | Mode>('all')
  const [pending, setPending] = React.useState<LibraryAction>()
  const [editing, setEditing] = React.useState<{ kind: 'edit' | 'duplicate'; draft: Draft }>()
  const [notice, setNotice] = React.useState('')
  const returnRow = React.useRef<string | undefined>(undefined)
  const returnStar = React.useRef<HTMLButtonElement | null>(null)
  const list = React.useRef<HTMLFieldSetElement>(null)
  React.useLayoutEffect(() => {
    // Disabling the fieldset during a save can blur the star. Respect any new focus the user chose.
    const star = returnStar.current
    if (busy || !star) return
    returnStar.current = null
    const doc = star.ownerDocument
    if (star.isConnected && (!doc.activeElement || doc.activeElement === doc.body)) {
      star.focus({ preventScroll: true })
    }
  }, [busy, lib.revision, error])
  React.useEffect(() => {
    if (editing || busy || pending || !returnRow.current) return
    const row = list.current?.querySelector<HTMLElement>(`[data-model-id="${CSS.escape(returnRow.current)}"]`)
    const target =
      row?.querySelector<HTMLButtonElement>('[data-action="edit"]') ??
      list.current?.querySelector<HTMLInputElement>('input[type="search"]')
    target?.focus()
    returnRow.current = undefined
  }, [editing, busy, pending])
  const [section, setSection] = React.useState<'models' | 'connections' | 'exchange'>('models')
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase())
  const whenFree = (fn: () => Promise<void>) => {
    if (busy) return
    setError('')
    setNotice('')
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
  const pin = (id: string, kind: 'model' | 'template') => (event: React.MouseEvent<HTMLButtonElement>) => {
    returnStar.current = event.currentTarget
    act(defaultPreference(lib, id, kind))
  }
  const openModel = (id: string, kind: 'use' | 'edit' | 'duplicate') => {
    const { draft } = modelAction(d, lib, id, kind)
    if (kind === 'use') return load(draft)
    setError('')
    setNotice('')
    returnRow.current = id
    setEditing({ kind, draft })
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
  const groups = React.useMemo(() => templateGroups(lib.templates, en), [lib.templates, en])
  const title =
    panel === 'manage'
      ? t('管理模型', 'Manage models')
      : tpl
        ? tpl.id
          ? t('编辑模板', 'Edit template')
          : t('保存为模板', 'Save as template')
        : t('提示词模板', 'Prompt templates')
  const leaveEditor = () => {
    if (panel === 'save-template') return close()
    setError('')
    setTpl(undefined)
  }
  if (editing)
    return (
      <SaveModel
        t={t}
        lib={lib}
        d={editing.draft}
        info={active && active.id === editing.draft.modelId ? info : undefined}
        libraryAction={editing.kind}
        close={() => setEditing(undefined)}
        refresh={refresh}
        onSaved={(model) => {
          setNotice(t(`已保存「${model}」`, `Saved “${model}”`))
        }}
      />
    )
  const cancelPending = () => {
    setPending(undefined)
    setError('')
  }
  const deleting = pending?.op === 'delete' ? removalLabel(lib, pending.kind, pending.id) : undefined
  return (
    <Modal title={title} close={pending ? cancelPending : tpl ? leaveEditor : close} busy={busy} t={t}>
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
          <p role="alert">
            {pending.op === 'delete'
              ? t(`确认删除「${deleting}」？此操作无法撤销。`, `Delete “${deleting}”? This cannot be undone.`)
              : t(
                  '导入时将覆盖冲突记录，可能需要重新绑定密钥。连接目标变化时，未随文件更新的关联模型会清除旧资料。',
                  'Overwrite conflicts? Credentials may need to be reconnected. Changed endpoints clear old metadata for linked models not updated by this file.',
                )}
          </p>
          <div className="mat-actions mat-end">
            <button autoFocus disabled={busy} onClick={cancelPending}>
              {t('取消', 'Cancel')}
            </button>
            <button disabled={busy} className="primary" onClick={() => act(pending, () => setData(undefined))}>
              {pending.op === 'delete' ? t('确认删除', 'Delete') : t('确认', 'Confirm')}
            </button>
          </div>
        </div>
      )}
      <fieldset ref={list} className="mat-stack" disabled={busy || !!pending}>
        {panel === 'manage' && (
          <>
            <div className="mat-tabs mat-manageTabs">
              <button aria-pressed={section === 'models'} onClick={() => setSection('models')}>
                {t('已保存模型', 'Saved models')} · {lib.models.length}
              </button>
              <button aria-pressed={section === 'connections'} onClick={() => setSection('connections')}>
                {t('连接', 'Connections')} · {lib.connections.length}
              </button>
              <button aria-pressed={section === 'exchange'} onClick={() => setSection('exchange')}>
                {t('导入 / 导出', 'Import / export')}
              </button>
            </div>
            {section !== 'exchange' && (
              <input
                type="search"
                autoFocus
                aria-label={t('搜索模型、连接或备注', 'Find models, connections or notes')}
                placeholder={t('搜索模型、连接或备注', 'Find models, connections or notes')}
                value={query}
                onChange={(e) => {
                  setNotice('')
                  setQuery(e.target.value)
                }}
              />
            )}
            {section === 'models' && (
              <>
                {notice && <small role="status">{notice}</small>}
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
                  const label = modelTitle(m, lib)
                  const source = sourceLabel(m, lib)
                  const capacity =
                    active?.id === m.id && activeCapacity
                      ? activeCapacity
                      : contextBadge(m.info?.id === m.model ? m.info : undefined, t)
                  return (
                    <div className="mat-item mat-entry" key={m.id} data-model-id={m.id}>
                      <div className="mat-entryInfo">
                        <strong>
                          {label}
                          {capacity && (
                            <small className="mat-capacity" title={capacity.hint}>
                              {capacity.text}
                            </small>
                          )}
                        </strong>
                        <small className="mat-origin">
                          {[source, m.model !== m.name && label === displayName(m.name) && displayName(m.model)]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                        {m.note && <small>{m.note}</small>}
                      </div>
                      <RowActions
                        t={t}
                        name={[label, source].filter(Boolean).join(' · ')}
                        use={() => openModel(m.id, 'use')}
                        edit={() => openModel(m.id, 'edit')}
                        duplicate={() => openModel(m.id, 'duplicate')}
                        remove={() => {
                          returnRow.current = m.id
                          remove('models', m.id)
                        }}
                        favorite={lib.defaultModel === m.id}
                        pin={pin(m.id, 'model')}
                      />
                    </div>
                  )
                })}
              </>
            )}
            {section === 'connections' && !lib.connections.length && (
              <small>{t('暂无已保存连接', 'No saved connections')}</small>
            )}
            {section === 'connections' &&
              lib.connections.map((c) => {
                const linked = lib.models.filter((m) => m.connectionId === c.id)
                const used = linked.length
                if (
                  !matches([c.name, saveAddress(c.url), ...linked.flatMap((m) => [m.name, m.model])].join(' '))
                )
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
            {section === 'exchange' && (
              <>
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
              </>
            )}
          </>
        )}
        {tpl && (
          <TemplateEditor
            initial={tpl}
            t={t}
            cancel={leaveEditor}
            save={(value) =>
              act({ op: 'template', template: value, revision: lib.revision }, () => {
                if (panel === 'save-template') onTemplateSaved(value.name)
                if (filter !== 'all') setFilter(value.userMode)
                leaveEditor()
              })
            }
          />
        )}
        {panel === 'templates' && !tpl && (
          <>
            <div className="mat-line mat-manageTabs">
              <div className="mat-tabs" role="group" aria-label={t('模板类型', 'Template type')}>
                {(
                  [
                    ['all', t('全部', 'All')],
                    ['text', t('文本', 'Text')],
                    ['json', 'JSON'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                    {label} · {groups[id].length}
                  </button>
                ))}
              </div>
              <button onClick={() => setTpl(templateDraft(d))}>
                {t('保存当前输入', 'Save current input')}
              </button>
            </div>
            <div className="mat-template-list" key={filter}>
              {groups[filter].map((p) => (
                <div className="mat-item" key={p.id}>
                  <div className="mat-clip">
                    <strong title={p.name}>{p.name}</strong>
                    <small>
                      {filter === 'all' && `${p.userMode === 'json' ? 'JSON' : t('文本', 'Text')} · `}
                      {p.user || p.system}
                    </small>
                  </div>
                  <RowActions
                    t={t}
                    name={p.name}
                    use={() => {
                      template(p)
                      close()
                    }}
                    favorite={p.id === lib.defaultTemplate}
                    pin={pin(p.id, 'template')}
                    duplicate={() => setTpl({ ...p, id: '', name: p.name + t(' 副本', ' copy') })}
                    edit={p.id.startsWith('builtin-') ? undefined : () => setTpl(p)}
                    remove={p.id.startsWith('builtin-') ? undefined : () => remove('templates', p.id)}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </fieldset>
    </Modal>
  )
}
