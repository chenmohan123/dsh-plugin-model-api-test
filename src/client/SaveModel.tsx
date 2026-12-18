import * as React from 'react'
import type { Draft, Library, ModelInfo, Translate } from '../shared/types.ts'
import { savedDraft } from '../shared/jobs.ts'
import { api } from './api.ts'
import { Modal } from './ui.tsx'
import { protocols } from './state.ts'
import { connectionLabel, displayName, modelTitle } from './sources.ts'
import { changeRows, hasEnteredCredentials, prepareSave, saveAddress, type SaveFields } from './save.ts'

interface Props {
  t: Translate
  lib: Library
  d: Draft
  info?: ModelInfo
  close: () => void
  refresh: (lib: Library) => void
  load: (d: Draft) => void
}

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

export function SaveModel({ t, lib, d, info, close, refresh, load }: Props) {
  const existing = lib.models.find((m) => m.id === d.modelId)
  const connection = lib.connections.find((c) => c.id === d.connectionId)
  const linked = connection ? lib.models.filter((m) => m.connectionId === connection.id) : []
  const [copy, setCopy] = React.useState(false)
  const [separate, setSeparate] = React.useState(false)
  const [name, setName] = React.useState(existing?.name ?? d.model)
  const [copyName, setCopyName] = React.useState<string>()
  const [alias, setAlias] = React.useState(connection?.name ?? URL.parse(d.url)?.host ?? '')
  const [independentName, setIndependentName] = React.useState<string>()
  const [context, setContext] = React.useState(String((info ?? existing?.info)?.context ?? ''))
  const [note, setNote] = React.useState(existing?.note ?? '')
  const [credential, setCredential] = React.useState<SaveFields['credential']>('keep')
  const [review, setReview] = React.useState<ReturnType<typeof prepareSave>>()
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const reviewHeading = React.useRef<HTMLHeadingElement>(null)
  const aliasInput = React.useRef<HTMLInputElement>(null)
  const editName = copy ? (copyName ?? name + t(' 副本', ' copy')) : name
  const connectionName = separate
    ? (independentName ?? (alias === connection?.name ? alias + t(' 副本', ' copy') : alias))
    : alias
  const prepared =
    review ??
    prepareSave(
      lib,
      d,
      { copy, separate, name: editName, connectionName, context, note, credential },
      info,
      t('手填', 'Manual'),
    )
  const { action, impact } = prepared
  const rows = connection ? changeRows(connection, prepared, t, d) : []
  const otherCount = impact.others.length
  const renameOnly = rows.length === 1 && rows[0].field === 'name'
  const entered = hasEnteredCredentials(d)
  const oldKey = !!connection?.hasKey && !separate
  const newModel = copy || !existing
  const endpoint = saveAddress(d.url, d)
  const addressInvalid = !d.provider && (!endpoint || (!!d.listUrl && !saveAddress(d.listUrl, d)))
  const invalidContext = !!context && (!Number.isSafeInteger(+context) || +context <= 0)
  const invalid =
    !d.model.trim() ||
    addressInvalid ||
    !editName.trim() ||
    (!d.provider && !connectionName.trim()) ||
    invalidContext
  const confirmLabel = t('确认更新共享连接', 'Confirm shared update')

  React.useLayoutEffect(() => {
    if (review) reviewHeading.current?.focus()
  }, [review])

  function chooseConnection(next: boolean) {
    setSeparate(next)
    setCredential('keep')
    setReview(undefined)
    setError('')
  }
  function back() {
    setReview(undefined)
    setError('')
    requestAnimationFrame(() => aliasInput.current?.focus())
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
      const next = await api<Library>('library', review ? { ...action, confirmShared: true } : action)
      const m = next.models.find((x) =>
        action.draft.modelId ? x.id === action.draft.modelId : !lib.models.some((old) => old.id === x.id),
      )
      refresh(next)
      if (!m) return close()
      const saved = savedDraft(d, next, m.id)
      if (!action.remember && !action.clearKey && !separate) {
        saved.key = d.key
        saved.headers = d.headers
      }
      load(saved)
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
        </div>
      )}
    </div>
  )

  return (
    <Modal
      title={review ? t('核对共享连接变更', 'Review shared changes') : t('保存模型', 'Save model')}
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
            {summary}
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
          </>
        ) : (
          <>
            <section className="mat-saveSection">
              <div className="mat-line">
                <h3>{t('模型设置', 'Model settings')}</h3>
                {existing && (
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
                  {t('上下文窗口', 'Context window')}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder={t('选填', 'Optional')}
                    aria-invalid={invalidContext}
                    value={context}
                    onChange={(e) => setContext(e.target.value)}
                  />
                </label>
              </div>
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
                <label>
                  {t('连接名称', 'Connection name')}{' '}
                  <span className="mat-hint">{t('仅用于识别', 'Display only')}</span>
                  <input
                    ref={aliasInput}
                    value={connectionName}
                    onChange={(e) => (separate ? setIndependentName : setAlias)(e.target.value)}
                  />
                </label>
                <div className="mat-endpoint">
                  <span>{t('接口地址', 'Endpoint')}</span>
                  <code>{endpoint || '—'}</code>
                  <small>
                    {protocols[d.protocol]} · {d.timeout} s
                  </small>
                </div>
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
                {separate && (
                  <small>
                    {t(
                      '为此模型新建连接。原连接保持不变，已保存的凭据不会复制。',
                      'Creates a connection for this model. The original stays unchanged and saved credentials are not copied.',
                    )}
                  </small>
                )}
                {(impact.canKeep || entered) && (
                  <label className="mat-saveCredentials">
                    <span>{t('密钥和敏感请求头', 'API key and private headers')}</span>
                    <select
                      value={credential}
                      onChange={(e) => setCredential(e.target.value as SaveFields['credential'])}
                    >
                      <option value="keep">
                        {impact.canKeep
                          ? t('保留已保存的凭据', 'Keep saved credentials')
                          : t('不保存本次输入', 'Do not save the entered credentials')}
                      </option>
                      {entered && (
                        <option value="remember">
                          {oldKey
                            ? t('用本次输入替换原凭据', 'Replace with the entered credentials')
                            : t('保存本次输入', 'Save the entered credentials')}
                        </option>
                      )}
                      {impact.canKeep && (
                        <option value="clear">{t('清除已保存的凭据', 'Clear saved credentials')}</option>
                      )}
                    </select>
                  </label>
                )}
                {entered && action.remember && oldKey && (
                  <small>
                    {t(
                      '保存会替换整组凭据，未重新输入的密钥或敏感头也会移除。',
                      'The entire credential set will be replaced. Omitted keys and private headers will be removed.',
                    )}
                  </small>
                )}
                {summary}
                {connection && !separate && !rows.length && (
                  <span className="mat-unchanged" role="status">
                    {newModel
                      ? t(
                          '新模型将复用原连接，连接设置不变。',
                          'The new model will reuse this connection without changing it.',
                        )
                      : t(
                          '本次只保存当前模型，连接设置不变。',
                          'Only this model will be saved. Connection settings stay unchanged.',
                        )}
                  </span>
                )}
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
          {!review && (
            <small>
              {t(
                '不保存提示词、图片、原始请求和回答。',
                'Prompts, images, raw requests and replies are excluded.',
              )}
            </small>
          )}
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
                    ? t('核对共享变更', 'Review changes')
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
