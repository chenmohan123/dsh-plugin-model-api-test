import * as React from 'react'
import type { Draft, Library, ModelInfo, Translate } from '../shared/types.ts'
import { normalizeWindows } from '../shared/contextWindow.ts'
import { parseWindowInput } from './contextWindow.ts'
import { api } from './api.ts'
import { Modal } from './ui.tsx'
import { protocols } from './state.ts'
import { expandConnection } from './consoleState.ts'
import { savedMetadata } from './overlays.ts'
import { connectionLabel, displayName, modelTitle } from './sources.ts'
import { changeRows, credentialControl, draftAfterSave, prepareSave, saveAddress } from './save.ts'

type Props = {
  t: Translate
  lib: Library
  d: Draft
  info?: ModelInfo
  close: () => void
  refresh: (lib: Library, editedId?: string) => void
} & (
  | { libraryAction?: undefined; load: (d: Draft) => void; onSaved?: never }
  | { libraryAction: 'edit' | 'duplicate'; load?: never; onSaved: (name: string) => void }
)

function Choice({
  label,
  options,
  second,
  change,
}: {
  label: string
  options: [string, string]
  second: boolean
  change: (second: boolean) => void
}) {
  const id = React.useId()
  return (
    <div className="mat-choice" role="radiogroup" aria-label={label}>
      {options.map((option, i) => (
        <label key={i}>
          <input type="radio" name={id} checked={second === !!i} onChange={() => change(!!i)} />
          <span>{option}</span>
        </label>
      ))}
    </div>
  )
}

export function SaveModel({ t, lib, d, info, close, refresh, load, libraryAction, onSaved }: Props) {
  const existing = lib.models.find((m) => m.id === d.modelId)
  const connection = lib.connections.find((c) => c.id === d.connectionId)
  const linked = connection ? lib.models.filter((m) => m.connectionId === connection.id) : []
  const [copy, setCopy] = React.useState(libraryAction === 'duplicate')
  const [separate, setSeparate] = React.useState(false)
  const [name, setName] = React.useState(existing?.name ?? d.model)
  const [copyName, setCopyName] = React.useState<string>()
  const [alias, setAlias] = React.useState(connection?.name ?? URL.parse(d.url)?.host ?? '')
  const [independentName, setIndependentName] = React.useState<string>()
  const windows = info ? normalizeWindows(info) : savedMetadata(d, lib)
  const [context, setContext] = React.useState(() => String(windows?.localContext ?? ''))
  const [note, setNote] = React.useState(existing?.note ?? '')
  const [rememberNew, setRememberNew] = React.useState(true)
  const [rememberExisting, setRememberExisting] = React.useState(false)
  const credentialHint = React.useId()
  const [review, setReview] = React.useState<ReturnType<typeof prepareSave>>()
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const reviewHeading = React.useRef<HTMLHeadingElement>(null)
  const aliasInput = React.useRef<HTMLInputElement>(null)
  const editName = copy ? (copyName ?? name + t(' 副本', ' copy')) : name
  const connectionName = separate
    ? (independentName ?? (alias === connection?.name ? alias + t(' 副本', ' copy') : alias))
    : alias
  const { entered, newConnection, credential } = credentialControl(
    d,
    separate,
    rememberNew,
    rememberExisting ? 'remember' : 'keep',
  )
  const fields = { copy, separate, name: editName, connectionName, context, note, credential }
  const prepared = review ?? prepareSave(lib, d, fields, info)
  const { action, impact } = prepared
  const rows = connection ? changeRows(connection, prepared, t, d) : []
  const otherCount = impact.others.length
  const renameOnly = rows.length === 1 && rows[0].field === 'name'
  const oldKey = !!connection?.hasKey && !separate
  const [expanded, setExpanded] = React.useState(() =>
    expandConnection(!!connection, separate, entered, rows.length),
  )
  const newModel = copy || !existing
  const endpoint = saveAddress(d.url, d)
  const addressInvalid = !d.provider && (!endpoint || (!!d.listUrl && !saveAddress(d.listUrl, d)))
  const invalidContext = parseWindowInput(context) === null
  const invalid =
    !d.model.trim() ||
    addressInvalid ||
    !editName.trim() ||
    (!d.provider && !connectionName.trim()) ||
    invalidContext
  const removing = impact.credential === 'clear' || impact.credential === 'detach'
  const confirmLabel = removing
    ? t('确认清除并保存', 'Clear credentials and save')
    : t('确认更新共享连接', 'Confirm shared update')

  React.useLayoutEffect(() => {
    if (review) reviewHeading.current?.focus()
  }, [review])

  function chooseConnection(next: boolean) {
    setSeparate(next)
    setExpanded(true)
    setRememberExisting(false)
    setReview(undefined)
    setError('')
  }
  function back() {
    setReview(undefined)
    setExpanded(true)
    setError('')
    requestAnimationFrame(() => aliasInput.current?.focus())
  }
  function reviewClear() {
    if (busy || invalid || !impact.canKeep || action.remember) return
    setError('')
    const clear = credentialControl(d, separate, rememberNew, 'clear')
    setReview(prepareSave(lib, d, { ...fields, credential: clear.credential }, info))
  }
  async function submit() {
    if (busy || invalid) return
    setError('')
    if (impact.confirm && !review) {
      setReview(prepared)
      return
    }
    setBusy(true)
    try {
      const next = await api<Library>(
        'library',
        review && otherCount ? { ...action, confirmShared: true } : action,
      )
      const m = next.models.find((x) =>
        action.draft.modelId ? x.id === action.draft.modelId : !lib.models.some((old) => old.id === x.id),
      )
      if (libraryAction) {
        refresh(next, m?.id)
        onSaved(displayName(action.name))
        return close()
      }
      refresh(next)
      if (!m) return close()
      load(draftAfterSave(d, next, m.id, action))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function reload() {
    setBusy(true)
    try {
      refresh(await api<Library>('library'))
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const summary = rows.length > 0 && (
    <div
      className={`mat-changes${impact.confirm || ['detach', 'clear', 'replace'].includes(impact.credential) ? ' is-warn' : ''}`}
    >
      <strong>
        {renameOnly
          ? t(
              '仅更改连接名称，接口地址和凭据不变',
              'Only the alias changes. The endpoint and credentials stay the same.',
            )
          : t('本次连接变更', 'Connection changes')}
      </strong>
      <dl>
        {rows.map(({ field, label, before, after }) => (
          <React.Fragment key={field}>
            <dt>{label}</dt>
            <dd>
              {before && (
                <>
                  <span>{before}</span> →{' '}
                </>
              )}
              {after}
            </dd>
          </React.Fragment>
        ))}
      </dl>
      {!!otherCount && (
        <div className="mat-also">
          <b>
            {renameOnly
              ? t(
                  `另有 ${otherCount} 个模型会显示新名称`,
                  `${otherCount} other model(s) will show the new name`,
                )
              : t(`还会影响 ${otherCount} 个已保存模型`, `Also affects ${otherCount} saved model(s)`)}
          </b>
          <div className="mat-chips">
            {impact.others.map((m) => (
              <span key={m.id}>{m.name}</span>
            ))}
          </div>
          {impact.resetsMetadata && (
            <small>
              {t(
                '将清除这些模型在原连接下的资料（含上下文窗口），保留生成参数和备注。',
                'Previous metadata, including context windows, will be cleared for these models. Generation settings and notes are kept.',
              )}
            </small>
          )}
        </div>
      )}
    </div>
  )

  return (
    <Modal
      title={
        review
          ? removing
            ? t('确认清除已保存的凭据', 'Confirm removal of saved credentials')
            : t('核对共享连接变更', 'Review shared changes')
          : libraryAction === 'edit'
            ? t('编辑模型', 'Edit model')
            : libraryAction === 'duplicate'
              ? t('复制模型', 'Duplicate model')
              : t('保存模型', 'Save model')
      }
      t={t}
      close={review ? back : close}
      busy={busy}
    >
      <fieldset className="mat-save" disabled={busy}>
        {review ? (
          <>
            <div>
              <h3 ref={reviewHeading} tabIndex={-1}>
                {connection && connectionLabel(connection, lib)}
              </h3>
              <p>
                {newModel ? t('新增模型', 'New model') : t('更新模型', 'Update model')} ·{' '}
                {existing && !copy && editName === existing.name
                  ? modelTitle(existing, lib)
                  : displayName(editName)}
              </p>
            </div>
            {removing && (
              <p role="alert">
                {impact.credential === 'detach'
                  ? t(
                      '连接目标已更改。确认保存将清除原凭据，不会将其用于新目标。',
                      'The target changed. Saving will remove the old credentials without using them on the new target.',
                    )
                  : t(
                      '确认后将保存本次修改，并清除该连接的密钥和敏感请求头。需要认证时须重新输入。',
                      'Confirming saves these changes and removes the API key and private headers from this connection. You will need to re-enter them for authentication.',
                    )}
                {impact.credential === 'detach' &&
                  entered &&
                  t(
                    ' 本次输入仅供当前草稿临时使用，不会保存。',
                    ' This draft can still use the new input temporarily. It will not be saved.',
                  )}
              </p>
            )}
            {summary}
            {!!otherCount && (
              <div className="mat-separateHint">
                <div>
                  <b>{t('只想对这个模型生效？', 'Only for this model?')}</b>
                  <small>
                    {t(
                      '独立连接保留原连接和其他模型的设置，不复制已保存的凭据。',
                      'Keep the original connection unchanged. Saved credentials are not copied.',
                    )}
                  </small>
                </div>
                <button onClick={() => chooseConnection(true)}>
                  {t('改用独立连接', 'Use a separate connection')}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <section className="mat-saveSection">
              <div className="mat-line">
                <h3>{t('模型设置', 'Model settings')}</h3>
                {existing && !libraryAction && (
                  <Choice
                    label={t('保存方式', 'Save mode')}
                    options={[t('更新当前模型', 'Update model'), t('另存为新模型', 'Save as new')]}
                    second={copy}
                    change={setCopy}
                  />
                )}
              </div>
              <div className="mat-modelFields">
                <label>
                  {t('显示名称', 'Display name')}
                  <input
                    autoFocus
                    value={editName}
                    onChange={(e) => (copy ? setCopyName : setName)(e.target.value)}
                  />
                </label>
                <label>
                  {t('本地上下文窗口', 'Local context window')}
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder={t('跟随服务端', 'Follow server')}
                    aria-invalid={invalidContext}
                    value={context}
                    onChange={(e) => setContext(e.target.value)}
                  />
                </label>
              </div>
              <small>
                {t('服务端上下文窗口：', 'Server context window: ')}
                {windows?.context?.toLocaleString('en-US') ?? t('未提供', 'Not provided')}
                {t(
                  '。本地值仅供显示，留空跟随服务端。',
                  '. Local values are for display only. Leave blank to follow the server.',
                )}
              </small>
              {invalidContext && (
                <small role="alert" className="mat-warn">
                  {t('上下文须为正整数。', 'Enter a positive integer for context.')}
                </small>
              )}
              <label>
                {t('备注', 'Note')} <span className="mat-hint">{t('选填', 'Optional')}</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <small>
                {t('模型 ID', 'Model ID')} · {displayName(d.model) || '—'}
                {d.provider && ` · DSH · ${displayName(d.provider)}`}
              </small>
            </section>
            {!d.provider && (
              <section className="mat-saveSection">
                <div className="mat-line">
                  <h3>{t('连接设置', 'Connection settings')}</h3>
                  {connection && (
                    <Choice
                      label={t('连接方式', 'Connection mode')}
                      options={[t('使用原连接', 'Use existing'), t('新建独立连接', 'New connection')]}
                      second={separate}
                      change={chooseConnection}
                    />
                  )}
                </div>
                <details
                  className="mat-foldConnection"
                  open={expanded}
                  onToggle={(e) => setExpanded(e.currentTarget.open)}
                >
                  <summary>
                    {displayName(connectionName) || t('连接名称', 'Connection name')}
                    <small>{endpoint || '—'}</small>
                  </summary>
                  <div className="mat-stack">
                    <label>
                      {t('连接名称', 'Connection name')}{' '}
                      <span className="mat-hint">{t('仅用于识别', 'Display only')}</span>
                      <input
                        ref={aliasInput}
                        value={connectionName}
                        onChange={(e) => (separate ? setIndependentName : setAlias)(e.target.value)}
                      />
                    </label>
                    <small>
                      {protocols[d.protocol]} · {d.timeout} s
                    </small>
                    {connection && !separate && (
                      <details className="mat-linked">
                        <summary>
                          {t(
                            `当前关联 ${linked.length} 个模型 · 查看共享设置`,
                            `${linked.length} linked model(s) · Shared settings`,
                          )}
                        </summary>
                        <div className="mat-chips">
                          {linked.map((m) => (
                            <span key={m.id}>{modelTitle(m, lib)}</span>
                          ))}
                        </div>
                        <small>
                          {t(
                            '共享连接名称、协议、接口与列表地址、调用路径、认证、请求头、凭据和超时。温度、输出上限等生成参数由各模型单独保存。',
                            'Models share the alias, protocol, endpoints, path, authentication, headers, credentials and timeout. Generation settings such as temperature and output limit belong to each model.',
                          )}
                        </small>
                      </details>
                    )}
                  </div>
                </details>
                {impact.canKeep && (
                  <div className="mat-line mat-storedCredentials">
                    <span>{t('已保存凭据', 'Credentials saved')}</span>
                    <button type="button" disabled={invalid || action.remember} onClick={reviewClear}>
                      {t('清除已保存的凭据…', 'Clear saved credentials…')}
                    </button>
                  </div>
                )}
                {entered && (
                  <div className="mat-saveCredentials">
                    <label>
                      <input
                        type="checkbox"
                        aria-describedby={credentialHint}
                        checked={action.remember}
                        onChange={(e) =>
                          (newConnection ? setRememberNew : setRememberExisting)(e.target.checked)
                        }
                      />
                      {oldKey
                        ? t('用本次输入替换已保存的凭据', 'Replace saved credentials with this input')
                        : t(
                            '记住本次输入的密钥和敏感请求头',
                            'Remember the API key and private headers entered here',
                          )}
                    </label>
                    <small id={credentialHint}>
                      {action.remember && oldKey
                        ? t(
                            '将替换整组凭据，未重新输入的密钥或敏感头也会移除。',
                            'This replaces the entire set. Any keys or private headers you omit will be removed.',
                          )
                        : action.remember
                          ? t(
                              '凭据由本机 DSH 管理，不随配置导出。',
                              'DSH manages credentials locally and excludes them from exports.',
                            )
                          : impact.canKeep
                            ? t(
                                '保留原凭据，不保存本次输入。',
                                'Keep the saved credentials without saving this input.',
                              )
                            : t(
                                '不保存本次输入的密钥和敏感请求头。',
                                'The entered key and private headers will not be saved.',
                              )}
                    </small>
                  </div>
                )}
                {separate && (
                  <small>
                    {t(
                      '原连接不变，已保存的凭据不会复制。',
                      'The original connection is unchanged. Saved credentials are not copied.',
                    )}
                  </small>
                )}
                {summary}
              </section>
            )}
            {(!d.model.trim() || addressInvalid) && (
              <span role="alert" className="mat-error">
                {t(
                  '请返回测试页，填写模型 ID 并检查接口和列表地址。',
                  'Check the model ID and endpoint URLs on the test page.',
                )}
              </span>
            )}
          </>
        )}
        {error && (
          <div className="mat-error" role="alert">
            {error} <button onClick={reload}>{t('重新加载配置', 'Reload library')}</button>
          </div>
        )}
        <div className="mat-saveFooter">
          <div className="mat-actions">
            <button onClick={review ? back : close}>
              {review ? t('返回编辑', 'Back') : t('取消', 'Cancel')}
            </button>
            <button className="primary" disabled={invalid} onClick={submit}>
              {busy
                ? t('处理中…', 'Working…')
                : review
                  ? confirmLabel
                  : impact.confirm
                    ? removing
                      ? t('核对凭据变更', 'Review credential changes')
                      : t('核对共享变更', 'Review changes')
                    : newModel
                      ? t('保存新模型', 'Save new model')
                      : t('保存更改', 'Save changes')}
            </button>
          </div>
        </div>
      </fieldset>
    </Modal>
  )
}
