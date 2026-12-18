import * as React from 'react'
import css from './style.css'
import type { Draft, Library, ModelInfo, Probe, Template, Translate, WireRequest } from '../shared/types.ts'
import { builtins, defaults } from '../shared/defaults.ts'
import { savedDraft } from '../shared/jobs.ts'
import { makeProbe } from '../discovery/probes.ts'
import { buildRequest } from '../protocols/request.ts'
import { Advanced, PromptEditor } from '../editor/index.tsx'
import { ConnectionBar } from './Connection.tsx'
import { LibraryDialog, type LibraryPanel } from './Library.tsx'
import { currentSource, displayName, modelLabel } from './sources.ts'
import { Batch, Result } from './Results.tsx'
import { Info, Modal, RequestView } from './ui.tsx'
import { api } from './api.ts'
import {
  canFocusDefault,
  dshId,
  edit,
  empty,
  labels,
  overrides,
  promptOnly,
  protocols,
  rawChanged,
  requestSummary,
  resolveTarget,
  sendShortcut,
  toggleStream,
  validateBatch,
  validatePrompt,
  type TestMode,
} from './state.ts'
import { useRuns, type Job, type Plan } from './useRuns.ts'

type Confirmation = Plan & { targets: (Job & ReturnType<typeof requestSummary>)[] }

export function App({ en }: { en: boolean }) {
  const t = React.useCallback<Translate>((zh, english) => (en ? english : zh), [en])
  const [d, set] = React.useState(() => defaults(en)),
    [lib, setLib] = React.useState<Library>(empty)
  const [catalog, setCatalog] = React.useState<ModelInfo[]>([]),
    [models, setModels] = React.useState<ModelInfo[]>([])
  const [info, setInfo] = React.useState<ModelInfo>(),
    [preview, setPreview] = React.useState<WireRequest>()
  const [panel, setPanel] = React.useState<LibraryPanel>(),
    [dialog, setDialog] = React.useState<'info' | 'list' | 'probe' | 'preview' | 'confirm'>()
  const [query, setQuery] = React.useState(''),
    [note, setNote] = React.useState(''),
    [error, setError] = React.useState('')
  const [mode, setMode] = React.useState<TestMode>('quick'),
    [targets, setTargets] = React.useState(['current'])
  const [n, setN] = React.useState(3),
    [limit, setLimit] = React.useState(1),
    [interval, setIntervalMs] = React.useState(0),
    [override, setOverride] = React.useState(false)
  const [plan, setPlan] = React.useState<Confirmation>(),
    [probes, setProbes] = React.useState<Probe[]>([])
  const [key, setKey] = React.useState(0),
    [protect, protectPrompt] = React.useState(false)
  const [clearCount, setClearCount] = React.useState(0)
  const [errors, mark] = React.useState<Record<string, string>>({})
  const [waiting, setWaiting] = React.useState(false)
  const inquiry = React.useRef<AbortController | null>(null),
    touched = React.useRef(false)
  const previewRequest = React.useRef<AbortController | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const resultsRef = React.useRef<HTMLDivElement>(null)
  const [overwritten, setOverwritten] = React.useState<string[]>([])
  const [discard, setDiscard] = React.useState<{ proceed: () => void }>()
  function invalidatePreview() {
    previewRequest.current?.abort()
    previewRequest.current = null
    setPreview(undefined)
  }
  function guard(proceed: () => void) {
    if (rawChanged(d)) setDiscard({ proceed })
    else proceed()
  }
  const runs = useRuns(t)
  const names = labels(t)
  const templates = [...builtins(en), ...lib.templates]
  const selected = lib.models.find((m) => m.id === d.modelId)
  const known =
    info ??
    models.find((m) => m.id === d.model) ??
    selected?.info ??
    catalog.find((m) => m.provider === d.provider && m.id === d.model && d.provider)
  const invalid = React.useCallback(
    (field: string, message: string) =>
      mark((old) => {
        if ((old[field] ?? '') === message) return old
        const next = { ...old }
        if (message) next[field] = message
        else delete next[field]
        return next
      }),
    [],
  )
  const close = () => {
    setPanel(undefined)
    setDialog(undefined)
    setPlan(undefined)
    setPreview(undefined)
  }
  const cancel = () => {
    inquiry.current?.abort()
    inquiry.current = null
    setWaiting(false)
  }
  const resetInputs = () => {
    invalidatePreview()
    mark({})
    setKey((k) => k + 1)
    setError('')
    setNote('')
  }
  const load = (draft: Draft) => {
    cancel()
    touched.current = true
    set(draft)
    resetInputs()
    setInfo(undefined)
    setModels([])
    close()
  }
  function preset(template: Template) {
    touched.current = true
    set((old) => ({ ...old, ...promptOnly(template), raw: undefined }))
    protectPrompt(template.id !== 'builtin-ok')
    resetInputs()
  }
  function change(patch: Partial<Draft>) {
    if (d.raw !== undefined && ['model', 'url', 'protocol', 'provider'].some((k) => k in patch)) {
      guard(() => {
        invalidatePreview()
        set((old) => edit(old, patch))
        setModels([])
        setInfo(undefined)
        cancel()
        close()
      })
      return
    }
    invalidatePreview()
    touched.current = true
    setError('')
    setNote('')
    if ('user' in patch && !('images' in patch)) protectPrompt(patch.user !== defaults(en).user)
    if ('userMode' in patch && patch.userMode === 'json') protectPrompt(true)
    if (
      ['url', 'protocol', 'auth', 'version', 'listUrl', 'dashMode', 'exact', 'key', 'headers'].some(
        (k) => k in patch,
      )
    ) {
      cancel()
      setModels([])
      setInfo(undefined)
      if ((d.key || d.stored) && !('key' in patch) && !('headers' in patch))
        setNote(t('连接已变更，请重新确认凭据。', 'Connection changed. Re-enter credentials if needed.'))
    }
    if ('model' in patch) {
      cancel()
      setInfo(undefined)
    }
    set((old) => edit(old, patch))
  }
  function refresh(next: Library) {
    setLib(next)
    set((old) => {
      if (!old.connectionId && !old.modelId) return old
      const c = next.connections.find((x) => x.id === old.connectionId)
      const m = next.models.find((x) => x.id === old.modelId)
      if ((old.connectionId && !c) || (old.modelId && !m))
        return { ...defaults(en), ...promptOnly(old), images: old.images }
      if (
        old.connectionVersion !== c?.recordVersion ||
        old.modelVersion !== m?.recordVersion ||
        (c && c.url !== old.url) ||
        (m && (m.provider !== old.provider || m.connectionId !== old.connectionId || m.model !== old.model))
      )
        return { ...defaults(en), ...promptOnly(old), images: old.images }
      return { ...old, revision: next.revision, stored: old.stored && !!c?.hasKey }
    })
  }
  React.useEffect(() => {
    const ctrl = new AbortController()
    const failure = (e: Error) => {
      if (!ctrl.signal.aborted) setError(e.message)
    }
    void api<Library>('library', {}, ctrl.signal)
      .then((snapshot) => {
        if (ctrl.signal.aborted) return
        setLib(snapshot)
        if (touched.current) return
        const tpl = [...builtins(en), ...snapshot.templates].find((p) => p.id === snapshot.defaultTemplate)
        const draft = tpl ? { ...defaults(en), ...promptOnly(tpl) } : defaults(en)
        if (tpl) protectPrompt(tpl.id !== 'builtin-ok')
        const next = snapshot.defaultModel ? savedDraft(draft, snapshot, snapshot.defaultModel) : draft
        // The saved connection collapses and unmounts its URL input. Move focus while it still exists.
        const root = rootRef.current
        if (next.modelId && root?.getClientRects().length) {
          const { activeElement, body } = root.ownerDocument
          const url = root.querySelector('.mat-connection .mat-fields input')
          const modal = !!root.querySelector('dialog[open]')
          if (
            url &&
            canFocusDefault(touched.current, activeElement === body ? null : activeElement, url, modal)
          )
            root.querySelector<HTMLTextAreaElement>('.mat-prompt textarea')?.focus({ preventScroll: true })
        }
        set(next)
      })
      .catch(failure)
    void api<ModelInfo[]>('catalog', {}, ctrl.signal)
      .then((list) => {
        if (!ctrl.signal.aborted) setCatalog(list)
      })
      .catch(failure)
    return () => {
      ctrl.abort()
      inquiry.current?.abort()
      previewRequest.current?.abort()
    }
  }, [en])
  const showResults = () => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  React.useEffect(() => {
    const el = resultsRef.current
    if (runs.busy && el && el.closest('.mat')!.clientWidth <= 920) showResults()
  }, [runs.busy])
  function action(fn: () => void | Promise<void>) {
    setError('')
    setNote('')
    try {
      void Promise.resolve(fn()).catch((e) => setError(String(e.message ?? e)))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  function checkEditors() {
    const err = Object.values(errors).find(Boolean)
    if (!err) return
    const field = resultsRef.current
      ?.closest('.mat')
      ?.querySelector<HTMLElement>('.mat-compose [aria-invalid=true]')
    if (field) {
      for (let el = field.parentElement; el && !el.classList.contains('mat-compose'); el = el.parentElement)
        if (el instanceof HTMLDetailsElement) el.open = true
      field.focus()
    }
    throw Error(err)
  }
  async function discover(detail: boolean) {
    cancel()
    setError('')
    setNote('')
    setQuery('')
    const ctrl = new AbortController()
    inquiry.current = ctrl
    setWaiting(true)
    if (detail) setDialog('info')
    try {
      const list = await api<ModelInfo[]>(
        'models',
        { draft: { ...d, images: [], raw: undefined, user: '', system: '' }, detail },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      if (detail) {
        setInfo(list[0] ?? known ?? { id: d.model })
        if (list[0]?.vision !== undefined) set((old) => ({ ...old, visionHint: list[0].vision }))
      } else {
        setModels(list)
        setDialog('list')
      }
      if (!list.length)
        setNote(t('未返回模型资料，仍可手动填写并测试。', 'No metadata returned. Enter the model ID manually.'))
    } catch (e) {
      if (!ctrl.signal.aborted) setError(String((e as Error).message))
    } finally {
      if (inquiry.current === ctrl) cancel()
    }
  }
  const isDefault = (x: Draft) =>
    !x.images.length && x.raw === undefined && !x.system && x.user === defaults(en).user
  function submit(probeList?: Probe[]) {
    if (runs.busy || waiting) return
    action(() => {
      const checking = !!probeList?.length
      if (!checking) checkEditors()
      const single = mode === 'quick' || checking
      if (!single && d.raw !== undefined)
        throw Error(t('多目标测试请切回表单模式。', 'Switch to form mode for multiple targets.'))
      const list = single ? ['current'] : targets
      const batch = mode === 'batch' && !checking
      if (mode === 'compare' && !checking && (list.length < 2 || list.length > 4))
        throw Error(t('请选择 2–4 个对比目标。', 'Choose 2–4 targets.'))
      if (batch) validateBatch(list.length, n, limit, interval)
      const jobs: Job[] = []
      for (const target of list) {
        const draft = resolveTarget(target, d, lib, catalog, !single && override)
        if (checking) {
          for (const probe of probeList!) {
            const test = makeProbe(draft, probe)
            validatePrompt(test)
            jobs.push({
              draft: test,
              target: probe,
              label: `${names[probe]} · ${draft.model}`,
              probe,
              expectOK: probe === 'connect',
            })
          }
        } else {
          validatePrompt(draft)
          if (single && !draft.provider) buildRequest(draft)
          const saved = lib.models.find((m) => m.id === draft.modelId)
          const label = saved
            ? modelLabel(saved, lib)
            : [displayName(draft.model), currentSource(draft, lib).source].filter(Boolean).join(' · ')
          jobs.push({ draft, target, label, expectOK: isDefault(draft) })
        }
      }
      const runPlan: Plan = {
        jobs: batch ? Array.from({ length: n }, () => jobs).flat() : jobs,
        batch,
        concurrency: batch ? limit : checking ? 1 : 4,
        interval: batch ? interval : 0,
      }
      if (single && !checking) return runs.start(runPlan)
      setPlan({ ...runPlan, targets: jobs.map((job) => ({ ...job, ...requestSummary(job.draft, job.label) })) })
      setDialog('confirm')
    })
  }
  const openPreview = () =>
    action(async () => {
      checkEditors()
      validatePrompt(d)
      invalidatePreview()
      const controller = new AbortController()
      previewRequest.current = controller
      try {
        const request = await api<WireRequest>('preview', { draft: d }, controller.signal)
        if (controller.signal.aborted || previewRequest.current !== controller) return
        setOverwritten(overrides(d))
        setPreview(request)
        setDialog('preview')
      } catch (e) {
        if (!controller.signal.aborted) throw e
      }
    })
  const raw = () =>
    action(() => {
      checkEditors()
      validatePrompt(d)
      change({ raw: JSON.stringify(buildRequest(d).body, null, 2) })
    })
  const found = models.filter((m) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(query.toLowerCase()))
  const targetsList = React.useMemo(
    () => [
      ['current', t('当前表单', 'Current form')],
      ...lib.models.map((m) => [m.id, modelLabel(m, lib)]),
      ...catalog.map((m) => [dshId(m), `${displayName(m.id)} · DSH · ${displayName(m.provider ?? '')}`]),
    ],
    [lib, catalog, t],
  )
  const editor = { d, t, change, invalid }
  const alerts = (
    <>
      {error && (
        <div className="mat-error" role="alert">
          {error}
        </div>
      )}
      {note && <small role="status">{note}</small>}
    </>
  )
  const multiple = runs.rows.length > 1 && !runs.batch
  return (
    <div
      ref={rootRef}
      className="mat"
      onKeyDown={(event) => {
        const modal = !!(dialog || panel || discard || (event.target as Element).closest('dialog'))
        if (sendShortcut(event.nativeEvent, modal) && !event.currentTarget.querySelector('dialog[open]')) {
          event.preventDefault()
          submit()
        }
      }}
    >
      <style>{css}</style>
      <div className="mat-wrap">
        <header className="mat-line mat-head">
          <h1>{t('模型测试', 'Model API test')}</h1>
          <div className="mat-tabs mat-modes">
            {(
              [
                ['quick', t('快速测试', 'Quick test')],
                ['compare', t('多模型对比', 'Compare')],
                ['batch', t('批量测试', 'Batch')],
              ] as const
            ).map(([id, title]) => (
              <button
                key={id}
                disabled={runs.busy}
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id)
                  runs.clear()
                  setError('')
                }}
              >
                {title}
              </button>
            ))}
          </div>
          <span className="mat-spacer" />
          <button
            onClick={() =>
              guard(() => {
                if (d.raw !== undefined) change({ raw: undefined })
                setPanel('manage')
              })
            }
          >
            {t('管理模型', 'Manage models')}
          </button>
        </header>
        <div className="mat-work">
          <div className="mat-stack mat-compose">
            <ConnectionBar
              key={clearCount}
              t={t}
              d={d}
              lib={lib}
              catalog={catalog}
              models={models}
              waiting={waiting}
              load={(next) => guard(() => load(next))}
              change={change}
              save={() =>
                action(() => {
                  checkEditors()
                  guard(() => {
                    if (d.raw !== undefined) change({ raw: undefined })
                    setPanel('save')
                  })
                })
              }
              discover={(detail) => void discover(detail)}
              cancel={cancel}
              probe={() => {
                setProbes([])
                setError('')
                setDialog('probe')
              }}
            />
            {waiting && <progress />}
            {mode !== 'quick' && (
              <section className="mat-card mat-stack">
                <div className="mat-line">
                  <b>
                    {t('选择测试目标', 'Select targets')} · {targets.length}
                  </b>
                  <small>{mode === 'compare' ? '2–4' : t('最多 100 次', '100 calls max')}</small>
                </div>
                <div className="mat-targets">
                  {targetsList.map(([id, label]) => (
                    <label key={id}>
                      <input
                        type="checkbox"
                        checked={targets.includes(id)}
                        onChange={(e) =>
                          setTargets(e.target.checked ? [...targets, id] : targets.filter((x) => x !== id))
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <label>
                  <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                  {t('共用当前温度和输出上限', 'Share temperature and output limit')}
                </label>
                {mode === 'batch' && (
                  <div className="mat-numbers">
                    <label>
                      {t('每模型次数', 'Repeats')}
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={n}
                        onChange={(e) => setN(+e.target.value)}
                      />
                    </label>
                    <label>
                      {t('并发数', 'Parallel')}
                      <input
                        type="number"
                        min={1}
                        max={4}
                        value={limit}
                        onChange={(e) => setLimit(+e.target.value)}
                      />
                    </label>
                    <label>
                      {t('间隔 (ms)', 'Delay (ms)')}
                      <input
                        type="number"
                        min={0}
                        max={60000}
                        value={interval}
                        onChange={(e) => setIntervalMs(+e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </section>
            )}
            <section className="mat-card mat-stack" key={key}>
              <div className="mat-line">
                <b>{t('测试输入', 'Test input')}</b>
                <span className="mat-spacer" />
                <select
                  className="mat-fit"
                  disabled={d.raw !== undefined}
                  value=""
                  onChange={(e) => {
                    const tpl = templates.find((x) => x.id === e.target.value)
                    if (tpl) preset(tpl)
                  }}
                  aria-label={t('提示词模板', 'Prompt templates')}
                >
                  <option value="">{t('选择模板', 'Templates')}</option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
                <button disabled={d.raw !== undefined} onClick={() => setPanel('templates')}>
                  {t('管理模板', 'Manage')}
                </button>
              </div>
              <div hidden={d.raw !== undefined}>
                <PromptEditor {...editor} en={en} protectPrompt={protect} />
              </div>
              <Advanced
                {...editor}
                onRaw={raw}
                reset={() => {
                  set((old) => ({ ...old, params: defaults(en).params, timeout: 120, raw: undefined }))
                  resetInputs()
                }}
                efforts={known?.efforts}
              />
            </section>
            <div className="mat-send">
              {!dialog && alerts}
              {!!runs.rows.length && (
                <div className="mat-feedback">
                  <small className="mat-live" role="status">
                    {runs.busy ? t('测试中', 'Running') : t('本轮已结束', 'Finished')} ·{' '}
                    {runs.rows.filter((r) => r.outcome).length}/{runs.rows.length}
                  </small>
                  <button onClick={showResults}>{t('查看结果', 'View results')} ↓</button>
                </div>
              )}
              <div className="mat-actions">
                {runs.busy ? (
                  <button className="primary" onClick={() => runs.stop()}>
                    {t('停止测试', 'Stop')}
                  </button>
                ) : (
                  <button className="primary" disabled={waiting} onClick={() => submit()}>
                    {mode === 'quick' ? t('发送测试', 'Send test') : t('开始测试', 'Start tests')}{' '}
                    <kbd>Ctrl ↵</kbd>
                  </button>
                )}
                {!d.provider && (
                  <button disabled={runs.busy} onClick={openPreview}>
                    {t('预览请求', 'Preview')}
                  </button>
                )}
                <button
                  onClick={() =>
                    guard(() => {
                      runs.clear()
                      load(defaults(en))
                      setClearCount((x) => x + 1)
                      protectPrompt(false)
                      setTargets(['current'])
                    })
                  }
                >
                  {t('清空', 'Clear')}
                </button>
                {!d.provider && d.raw === undefined && (
                  <label>
                    <input
                      type="checkbox"
                      checked={d.params.stream}
                      onChange={(e) => change({ params: toggleStream(d.params, e.target.checked) })}
                    />
                    {t('流式输出', 'Stream')}
                  </label>
                )}
              </div>
              <small>
                {t(
                  '单轮调用，不保留历史。服务商可能收费。',
                  'Single turn. No history. Provider charges may apply.',
                )}
              </small>
            </div>
          </div>
          <div ref={resultsRef} className={`mat-results ${multiple ? 'many' : ''}`}>
            {runs.busy && runs.batch && (
              <div className="mat-line mat-inlineStop">
                <b>{t('批量测试中', 'Batch in progress')}</b>
                <button onClick={() => runs.stop()}>{t('停止全部', 'Stop all')}</button>
              </div>
            )}
            {!runs.rows.length ? (
              <section className="mat-card mat-blank">
                <div className="mat-line">
                  <b>{t('测试结果', 'Test result')}</b>
                  <small>{t('等待发送', 'Ready')}</small>
                </div>
                <div className="mat-empty">
                  <svg
                    width="44"
                    height="44"
                    viewBox="0 0 44 44"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 23h8l5-13 6 24 5-11h8" />
                  </svg>
                  <h3>{t('发送一次，验证模型调用', 'Send a request to test your model')}</h3>
                  <p>
                    {t(
                      '选择已配置的模型，或填写地址和模型名。',
                      'Select a configured model, or enter an endpoint and model ID.',
                    )}
                  </p>
                  <small>
                    {t(
                      '这里会显示回答、耗时和 Token 用量。',
                      'Replies, latency and token usage will appear here.',
                    )}
                  </small>
                </div>
              </section>
            ) : runs.batch ? (
              <Batch rows={runs.rows} t={t} />
            ) : (
              runs.rows.map((r) => (
                <Result r={r} key={r.id} t={t} en={en} now={runs.now} stop={() => runs.stop(r.id)} />
              ))
            )}
          </div>
        </div>
      </div>
      {panel && (
        <LibraryDialog
          t={t}
          en={en}
          panel={panel}
          close={close}
          lib={lib}
          d={d}
          info={known}
          refresh={refresh}
          load={load}
          template={preset}
        />
      )}
      {discard && (
        <Modal
          t={t}
          title={t('丢弃原始请求的修改？', 'Discard raw request changes?')}
          close={() => setDiscard(undefined)}
        >
          <div className="mat-actions">
            <button autoFocus onClick={() => setDiscard(undefined)}>
              {t('继续编辑', 'Keep editing')}
            </button>
            <button
              onClick={() => {
                setDiscard(undefined)
                discard.proceed()
              }}
            >
              {t('丢弃修改', 'Discard')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'list' && (
        <Modal t={t} title={t('选择模型', 'Select model')} close={close}>
          {alerts}
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('搜索模型名称或 ID', 'Search by name or ID')}
          />
          <small>
            {found.length} / {models.length}
          </small>
          <div className="mat-list">
            {found.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  close()
                  guard(() => {
                    set((old) => edit(old, { model: m.id, visionHint: m.vision }))
                    setInfo(m)
                    setError('')
                    touched.current = true
                  })
                }}
              >
                <b>{m.id}</b>
                <small>
                  {m.name === m.id ? '' : m.name} {m.context ? ` · ${m.context} tokens` : ''}
                </small>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'info' && (
        <Modal
          t={t}
          title={t('模型信息', 'Model info')}
          close={() => {
            cancel()
            close()
          }}
        >
          {alerts}
          {waiting && <progress />}
          <Info info={known ?? { id: d.model }} t={t} />
          <small>
            {t(
              '仅展示已知资料。接口可用性以实际调用为准。',
              'Metadata only. Verify availability by sending a test.',
            )}
          </small>
          <button onClick={() => void discover(true)} disabled={waiting}>
            {t('刷新信息', 'Refresh')}
          </button>
        </Modal>
      )}
      {dialog === 'preview' && preview && (
        <Modal title={t('请求预览', 'Request preview')} t={t} close={close}>
          {!!overwritten.length && (
            <div className="mat-confirm">
              {t('额外参数覆盖了表单值', 'Extra fields override form values')} · <b>{overwritten.join(', ')}</b>
            </div>
          )}
          <RequestView request={preview} t={t} />
        </Modal>
      )}
      {dialog === 'probe' && (
        <Modal title={t('验证模型能力', 'Verify capabilities')} close={close} t={t}>
          {alerts}
          <small>
            {t(
              '使用内置独立样例，不会发送当前的提示词或图片。',
              'Uses built-in samples without your current prompt or images.',
            )}
          </small>
          {(Object.keys(names) as Probe[]).map((p) => {
            const disabled = d.provider && p !== 'connect' && p !== 'thinking'
            return (
              <label key={p}>
                <input
                  type="checkbox"
                  disabled={!!disabled}
                  checked={probes.includes(p)}
                  onChange={(e) => setProbes(e.target.checked ? [...probes, p] : probes.filter((x) => x !== p))}
                />
                {names[p]} {disabled && <small>{t('需要直连', 'Direct API only')}</small>}
              </label>
            )
          })}
          <button
            className="primary"
            disabled={!probes.length || runs.busy || waiting}
            onClick={() => submit(probes)}
          >
            {t('核对测试请求', 'Review requests')} · {probes.length}
          </button>
        </Modal>
      )}
      {dialog === 'confirm' && plan && (
        <Modal t={t} title={t('确认测试范围', 'Confirm tests')} close={close}>
          <b>
            {t(
              `将发送 ${plan.jobs.length} 次请求，可能产生费用。`,
              `${plan.jobs.length} calls may incur charges.`,
            )}
          </b>
          {plan.targets.map((j) => (
            <div key={j.target} className="mat-stack mat-summary">
              <b>
                {j.label} · {j.draft.provider ? 'DSH' : protocols[j.draft.protocol]}
              </b>
              <code>{j.address}</code>
              <small>{j.probe ? names[j.probe] : `${j.draft.images.length} ${t('张图片', 'images')}`}</small>
              <details>
                <summary>{t('参数', 'Parameters')}</summary>
                <pre>{JSON.stringify(j.params, null, 2)}</pre>
              </details>
            </div>
          ))}
          <div className="mat-actions">
            <button
              className="primary"
              onClick={() => {
                close()
                void runs.start(plan)
              }}
            >
              {t('确认发送', 'Confirm and send')}
            </button>
            <button onClick={close}>{t('取消', 'Cancel')}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
