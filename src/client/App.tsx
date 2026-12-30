import * as React from 'react'
import css from './style.css'
import type { Draft, Library, ModelInfo, Probe, Template, Translate, WireRequest } from '../shared/types.ts'
import { defaults } from '../shared/defaults.ts'
import { connectionDraft } from '../shared/jobs.ts'
import { makeProbe } from '../discovery/probes.ts'
import { buildRequest } from '../protocols/request.ts'
import { Advanced, PromptEditor } from '../editor/index.tsx'
import { ConnectionBar } from './Connection.tsx'
import { LibraryDialog, type LibraryPanel } from './Library.tsx'
import { currentSource, displayName, modelLabel, modelTitle } from './sources.ts'
import { Results } from './Results.tsx'
import { Glyph, ModeBar, ModelTree } from './Console.tsx'
import { applyTemplate, editPromptForm, expectsOK, promptForm } from './prompts.ts'
import { TemplateMenu } from './TemplateMenu.tsx'
import {
  afterReorder,
  cleanTargets,
  countCalls,
  draftChoice,
  duplicateTarget,
  editorIssue,
  enterMode,
  hasCurrentOverlap,
  initialTargets,
  manualDraft,
  modelEntry,
  modelGroups,
  pinCurrentTargets,
  promptDraft,
  runSignature,
  selectTarget,
  startingDraft,
  targetLabels,
  treeReorder,
  type TreeDrop,
  type TreeItem,
} from './consoleState.ts'
import { Modal, RequestView } from './ui.tsx'
import { ModelInfoDialog } from './ModelInfoDialog.tsx'
import {
  afterModelEdit,
  detailResult,
  knownMetadata,
  listMatch,
  savedMetadata,
  savedTarget,
  type DetailResult,
} from './overlays.ts'
import { applyWindow, contextAction, contextBadge, sameWindowDraft, recoverWindow } from './contextWindow.ts'
import { api } from './api.ts'
import {
  canFocusDefault,
  edit,
  empty,
  labels,
  overrides,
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
  const [form, setForm] = React.useState(() => promptForm(defaults(en))),
    [lib, setLib] = React.useState<Library>(empty)
  const d = form.draft
  // Connection and parameter updates replace only the active request, never the parked prompt drafts.
  function set(update: React.SetStateAction<Draft>) {
    setForm((old) => ({ ...old, draft: typeof update === 'function' ? update(old.draft) : update }))
  }
  const [catalog, setCatalog] = React.useState<ModelInfo[]>([]),
    [models, setModels] = React.useState<ModelInfo[]>([])
  const [lookup, setLookup] = React.useState<DetailResult>(),
    [preview, setPreview] = React.useState<WireRequest>()
  const [detailError, setDetailError] = React.useState('')
  const [panel, setPanel] = React.useState<LibraryPanel>(),
    [dialog, setDialog] = React.useState<
      'info' | 'list' | 'probe' | 'preview' | 'confirm' | 'reset' | 'models' | 'targets'
    >()
  const [savedTemplate, setSavedTemplate] = React.useState('')
  React.useEffect(() => {
    if (!savedTemplate) return
    const id = window.setTimeout(() => setSavedTemplate(''), 2400)
    return () => window.clearTimeout(id)
  }, [savedTemplate])
  const [query, setQuery] = React.useState(''),
    [note, setNote] = React.useState(''),
    [error, setError] = React.useState('')
  const [mode, setMode] = React.useState<TestMode>('quick')
  const [selections, setSelections] = React.useState<Partial<Record<TestMode, string[]>>>({})
  const [pane, setPane] = React.useState<'input' | 'result'>('input')
  const [hidden, hideSidebar] = React.useState(false)
  const [narrow, setNarrow] = React.useState(false)
  const [paramsOpen, setParamsOpen] = React.useState(false)
  const [revision, dirty] = React.useReducer((r: number) => r + 1, 0)
  const [picking, setPicking] = React.useState<string[]>([])
  const [n, setN] = React.useState(3),
    [limit, setLimit] = React.useState(1),
    [interval, setIntervalMs] = React.useState(0),
    [override, setOverride] = React.useState(false)
  const [plan, setPlan] = React.useState<Confirmation>(),
    [probes, setProbes] = React.useState<Probe[]>([])
  const [key, setKey] = React.useState(0)
  const [sourceKey, setSourceKey] = React.useState(0)
  const [errors, mark] = React.useState<Record<string, string>>({})
  const [waiting, setWaiting] = React.useState(false)
  const inquiry = React.useRef<AbortController | null>(null),
    touched = React.useRef(false)
  const previewRequest = React.useRef<AbortController | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const workRef = React.useRef<HTMLDivElement>(null)
  const resultsRef = React.useRef<HTMLDivElement>(null)
  const scroll = React.useRef({ input: 0, result: 0 })
  const [overwritten, setOverwritten] = React.useState<string[]>([])
  const [discard, setDiscard] = React.useState<{ proceed: () => void }>()
  const [ordering, setOrdering] = React.useState(false)
  const orderingRef = React.useRef(false)
  function invalidatePreview() {
    previewRequest.current?.abort()
    previewRequest.current = null
    setPreview(undefined)
  }
  function guard(proceed: () => void) {
    if (rawChanged(d)) setDiscard({ proceed })
    else proceed()
  }
  const groups = React.useMemo(() => modelGroups(lib, catalog, t), [lib, catalog, t])
  const selectedId = currentSource(d, lib).id
  const multi = mode !== 'quick'
  const entry = modelEntry(mode, hidden, narrow)
  const choosingTargets = dialog === 'targets'
  const targets = React.useMemo(
    () => (multi ? cleanTargets(selections[mode] ?? [], selectedId, lib, catalog) : ['current']),
    [multi, mode, selections, selectedId, lib, catalog],
  )
  const signature = React.useMemo(
    () => runSignature({ mode, revision, ids: targets, repeat: n, parallel: limit, interval, override }, lib),
    [mode, revision, targets, n, limit, interval, override, lib],
  )
  const runs = useRuns(t, mode, signature)
  const count = countCalls(mode, targets.length, n)
  const usingDraft = !multi || targets.includes('current')
  const prompt = React.useMemo(() => promptDraft(d, targets, lib, catalog), [d, targets, lib, catalog])
  const activeTargets = React.useMemo(() => targetLabels(targets, groups, d, t), [targets, groups, d, t])
  const names = labels(t)
  const known = React.useMemo(
    () => knownMetadata(d, lib, lookup, models, catalog),
    [d, lib, lookup, models, catalog],
  )
  const capacity = contextBadge(known, t, lookup)
  const storedTarget = savedTarget(d, lib)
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
    setParamsOpen(false)
  }
  const cancel = () => {
    inquiry.current?.abort()
    inquiry.current = null
    setWaiting(false)
  }
  const resetInputs = () => {
    dirty()
    invalidatePreview()
    mark({})
    setKey((k) => k + 1)
    setError('')
    setNote('')
  }
  const load = (draft: Draft, reset = false, active = mode) => {
    cancel()
    touched.current = true
    const nextId = currentSource(draft, lib).id
    setSelections((old) => pinCurrentTargets(old, active, selectedId, nextId))
    if (reset) setForm(promptForm(draft, lib.defaultTemplate))
    else set(draft)
    setSourceKey((x) => x + 1)
    setPane('input')
    scroll.current.input = 0
    if (workRef.current) workRef.current.scrollTop = 0
    resetInputs()
    setLookup(undefined)
    setModels([])
    close()
  }
  React.useEffect(() => {
    if (!sourceKey) return
    const root = rootRef.current
    if (!root || root.querySelector('dialog[open]')) return
    const selector =
      d.provider || d.modelId
        ? '.mat-prompt textarea'
        : d.url
          ? '.mat-connection input[list]'
          : '.mat-connection .mat-fields input'
    root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }, [sourceKey])
  function preset(template: Template) {
    touched.current = true
    setForm((old) => applyTemplate(old, template, en))
    // A template changes prompts only. Remounting would exit full screen and cancel image reads.
    invalidatePreview()
    dirty()
    setError('')
    setNote('')
  }
  function change(patch: Partial<Draft>) {
    if (d.raw !== undefined && ['model', 'url', 'protocol', 'provider'].some((k) => k in patch)) {
      guard(() => {
        dirty()
        invalidatePreview()
        set((old) => edit(old, patch))
        setModels([])
        setLookup(undefined)
        cancel()
        close()
      })
      return
    }
    invalidatePreview()
    dirty()
    touched.current = true
    setError('')
    setNote('')
    if (
      ['url', 'protocol', 'auth', 'version', 'listUrl', 'dashMode', 'exact', 'key', 'headers'].some(
        (k) => k in patch,
      )
    ) {
      cancel()
      setModels([])
      setLookup(undefined)
      if ((d.key || d.stored) && !('key' in patch) && !('headers' in patch))
        setNote(t('连接已变更，请重新确认凭据。', 'Connection changed. Re-enter credentials if needed.'))
    }
    if ('model' in patch) {
      cancel()
      setLookup(undefined)
    }
    setForm((old) => editPromptForm(old, patch, en))
  }
  function refresh(next: Library, editedId?: string) {
    setLib(next)
    if (
      (d.modelId && d.modelVersion !== next.models.find((m) => m.id === d.modelId)?.recordVersion) ||
      (d.connectionId &&
        d.connectionVersion !== next.connections.find((c) => c.id === d.connectionId)?.recordVersion)
    ) {
      dirty()
      setLookup(undefined)
      setModels([])
    }
    set((old) => afterModelEdit(old, next, editedId, en))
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
        const next = startingDraft(snapshot, en)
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
        setForm(promptForm(next, snapshot.defaultTemplate))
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
  React.useLayoutEffect(() => {
    const root = rootRef.current!
    const resize = () => setNarrow(root.clientWidth < 780)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(root)
    return () => observer.disconnect()
  }, [])
  function switchPane(next: 'input' | 'result') {
    if (pane === next) return
    if (narrow) scroll.current[pane] = workRef.current?.scrollTop ?? 0
    setPane(next)
  }
  React.useLayoutEffect(() => {
    if (narrow && workRef.current) workRef.current.scrollTop = scroll.current[pane]
  }, [narrow, pane, mode])
  function launch(next: Plan) {
    scroll.current.result = 0
    switchPane('result')
    void runs.start(next)
    if (narrow && workRef.current) workRef.current.scrollTop = 0
  }
  function switchMode(next: TestMode) {
    if (next === mode || runs.busy) return
    const go = () => {
      cancel()
      invalidatePreview()
      close()
      setError('')
      setNote('')
      if (d.raw !== undefined) change({ raw: undefined })
      setSelections((old) => enterMode(old, next, d))
      setMode(next)
      setPane('input')
      scroll.current = { input: 0, result: 0 }
      if (workRef.current) workRef.current.scrollTop = 0
    }
    if (d.raw !== undefined) guard(go)
    else go()
  }
  function action(fn: () => void | Promise<void>) {
    setError('')
    setNote('')
    const fail = (e: unknown) => {
      setError(String((e as Error)?.message ?? e))
      if (!dialog) switchPane('input')
    }
    try {
      void Promise.resolve(fn()).catch(fail)
    } catch (e) {
      fail(e)
    }
  }
  function checkEditors(purpose: 'request' | 'model' = 'request') {
    const issue = editorIssue(errors, usingDraft, purpose)
    if (!issue) return
    const [name, err] = issue
    if (name === 'parameterIssue') openParameters(true)
    const field =
      purpose === 'model'
        ? undefined
        : resultsRef.current?.closest('.mat')?.querySelector<HTMLElement>('.mat-compose [aria-invalid=true]')
    if (field) {
      for (let el = field.parentElement; el && !el.classList.contains('mat-compose'); el = el.parentElement)
        if (el instanceof HTMLDetailsElement) el.open = true
      field.focus()
    }
    throw Error(err)
  }
  async function discover(detail: boolean) {
    cancel()
    if (detail) {
      setLookup({ info: known, status: 'loading' })
      setDetailError('')
      setDialog('info')
    } else {
      setError('')
      setNote('')
      setQuery('')
    }
    const ctrl = new AbortController()
    inquiry.current = ctrl
    setWaiting(true)
    try {
      const list = await api<ModelInfo[]>(
        'models',
        { draft: { ...d, images: [], raw: undefined, user: '', system: '' }, detail },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      if (detail) {
        setLookup(detailResult(known, list[0]))
        if (list[0]?.vision !== undefined) set((old) => ({ ...old, visionHint: list[0].vision }))
      } else {
        setModels(list)
        const match = listMatch(known, list, d.model)
        if (match) setLookup(match)
        setDialog('list')
        if (!list.length)
          setNote(
            t('未返回模型资料，仍可手动填写并测试。', 'No metadata returned. Enter the model ID manually.'),
          )
      }
    } catch (e) {
      if (ctrl.signal.aborted) return
      const message = String((e as Error).message)
      if (detail) {
        setDetailError(message)
        setLookup({ info: known, status: 'failed' })
      } else setError(message)
    } finally {
      if (inquiry.current === ctrl) cancel()
    }
  }
  async function applyContext(local?: number) {
    const info = lookup?.info
    const action = contextAction(d, lib, info, local)
    if (action) {
      const next = await api<Library>('library', action)
      setLib(next)
      set((old) => afterModelEdit(old, next, action.id, en))
    }
    setLookup(applyWindow(lookup, d.model.trim(), local))
  }
  async function reloadContext() {
    const next = await api<Library>('library')
    const result = recoverWindow(d, next, lookup ?? { status: 'missing' })
    setLib(next)
    set(result.draft)
    setLookup(result.lookup)
    setModels([])
    setDetailError('')
    return result.attached
  }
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
            validatePrompt(test, t)
            jobs.push({
              draft: test,
              target: probe,
              label: `${names[probe]} · ${displayName(draft.model)}`,
              modelName: displayName(draft.model),
              probe,
              expectOK: probe === 'connect',
            })
          }
        } else {
          validatePrompt(draft, t)
          if (single && !draft.provider) buildRequest(draft)
          const saved = lib.models.find((m) => m.id === draft.modelId)
          const label = saved
            ? modelLabel(saved, lib)
            : [displayName(draft.model), currentSource(draft, lib).source].filter(Boolean).join(' · ')
          const modelName = saved ? modelTitle(saved, lib) : displayName(draft.model)
          jobs.push({ draft, target, label, modelName, expectOK: expectsOK(draft, en) })
        }
      }
      if (!single && duplicateTarget(jobs.map((job) => job.draft)))
        throw Error(
          t(
            '存在相同的模型、连接和参数，请移除重复目标。',
            'Remove duplicate targets with identical model, connection and settings.',
          ),
        )
      const runPlan: Plan = {
        jobs: batch ? Array.from({ length: n }, () => jobs).flat() : jobs,
        batch,
        concurrency: batch ? limit : checking ? 1 : 4,
        interval: batch ? interval : 0,
      }
      invalidatePreview()
      if (single && !checking) return launch(runPlan)
      setPlan({ ...runPlan, targets: jobs.map((job) => ({ ...job, ...requestSummary(job.draft, job.label) })) })
      setDialog('confirm')
    })
  }
  const openPreview = () =>
    action(async () => {
      checkEditors()
      validatePrompt(d, t)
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
  const raw = (draft: Draft = d) =>
    action(() => {
      validatePrompt(draft, t)
      const body = JSON.stringify(buildRequest(draft).body, null, 2)
      touched.current = true
      cancel()
      invalidatePreview()
      if (!sameWindowDraft(d, draft)) {
        setLookup(undefined)
        setModels([])
      }
      setParamsOpen(false)
      set({ ...draft, raw: body })
      dirty()
    })
  const found = models.filter((m) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(query.toLowerCase()))
  const setTargets = (ids: string[]) => {
    touched.current = true
    cancel()
    invalidatePreview()
    setSelections((old) => ({ ...old, [mode]: ids }))
  }
  function toggle(id: string, popup = false) {
    const before = popup ? picking : targets
    const next = selectTarget(mode, before, id, selectedId)
    if (next === before) {
      setError(
        mode === 'compare'
          ? t('最多对比 4 个目标。', 'Compare up to 4 targets.')
          : t('最多选择 100 个目标。', 'Select up to 100 targets.'),
      )
      return
    }
    setError('')
    setNote('')
    if (popup) setPicking(next)
    else setTargets(next)
  }
  async function reorder(active: TreeItem, target: TreeDrop) {
    if (orderingRef.current) return
    const request = treeReorder(lib, groups, active, target)
    if (!request) return
    orderingRef.current = true
    setOrdering(true)
    setError('')
    try {
      const next = await api<Library>('library', request)
      setLib(next)
      set((old) => afterReorder(old, request.revision, next))
    } catch (e) {
      const message = String((e as Error)?.message ?? e)
      setError(
        message === 'Unsupported action'
          ? t(
              '当前插件后端不支持排序，请重新加载「模型测试」后刷新页面。',
              'Reload the Model API test plugin and refresh the page to enable sorting.',
            )
          : message,
      )
    } finally {
      orderingRef.current = false
      setOrdering(false)
    }
  }
  function openTree(intent: 'models' | 'targets') {
    if (runs.busy) return
    cancel()
    invalidatePreview()
    setError('')
    setNote('')
    if (intent === 'targets') setPicking(targets)
    setDialog(intent)
  }
  function pickModel(id: string) {
    if (runs.busy) return
    const choice = draftChoice(id, selectedId, targets)
    if (choice === 'current') {
      close()
      setError('')
      switchPane('input')
      return
    }
    if (choice === 'duplicate') {
      setError(
        t(
          '该模型已在测试目标中。请先从目标中移除，再切换当前表单。',
          'This model is already a test target. Remove it from the targets before switching the current form.',
        ),
      )
      return
    }
    close()
    guard(() => action(() => load(id ? resolveTarget(id, d, lib, catalog) : manualDraft(d))))
  }
  const tree = {
    t,
    groups,
    selected: selectedId,
    activeCapacity: storedTarget || !d.modelId ? capacity : undefined,
    favorite: lib.defaultModel,
    busy: runs.busy,
    manual: () => pickModel(''),
    add: (id: string) => {
      const c = lib.connections.find((x) => x.id === id)
      if (!c) return
      close()
      guard(() => load(connectionDraft(d, lib, c)))
    },
    reorder: ordering ? undefined : reorder,
  }
  function closeTree() {
    setError('')
    close()
  }
  const openParameters = (open: boolean) => {
    if (open) {
      touched.current = true
      cancel()
      invalidatePreview()
    }
    setParamsOpen(open)
  }
  function resetForm() {
    if (runs.busy) return
    runs.clear()
    const next = startingDraft(lib, en)
    load(next, true)
    setSelections((old) => ({ ...old, [mode]: initialTargets(next) }))
    setOverride(false)
    setLimit(1)
    setN(3)
    setIntervalMs(0)
  }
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
  const send = runs.busy ? (
    <button type="button" className="mat-stop" onClick={() => runs.stop()}>
      <Glyph name="stop" />
      {runs.rows.length > 1 ? t('停止全部', 'Stop all') : t('停止', 'Stop')}
    </button>
  ) : (
    <button
      type="button"
      className="primary mat-run"
      disabled={waiting}
      onClick={() => submit()}
      title={t('发送测试 · Ctrl+Enter', 'Send test · Ctrl+Enter')}
    >
      <Glyph name="send" />
      {mode === 'quick'
        ? t('发送测试', 'Send test')
        : mode === 'batch'
          ? t('开始批测', 'Run batch')
          : t('开始对比', 'Compare')}
      <kbd>Ctrl ↵</kbd>
    </button>
  )
  const templateTools = (
    <TemplateMenu
      t={t}
      en={en}
      mode={d.userMode}
      saved={lib.templates}
      disabled={d.raw !== undefined}
      savedName={savedTemplate}
      clearFeedback={() => setSavedTemplate('')}
      apply={preset}
      show={(panel) => {
        cancel()
        invalidatePreview()
        setPanel(panel)
      }}
    />
  )
  return (
    <div
      ref={rootRef}
      className="mat"
      onKeyDown={(event) => {
        const modal = !!(
          dialog ||
          panel ||
          discard ||
          paramsOpen ||
          (event.target as Element).closest('dialog, .mat-tree, .mat-toolbarMenu')
        )
        if (sendShortcut(event.nativeEvent, modal) && !event.currentTarget.querySelector('dialog[open]')) {
          event.preventDefault()
          submit()
        }
      }}
    >
      <style>{css}</style>
      <div className="mat-wrap" data-sidebar={entry.sidebar}>
        <ModeBar
          t={t}
          busy={runs.busy}
          mode={mode}
          select={switchMode}
          hidden={!entry.sidebar}
          narrow={narrow}
          toggle={() => (narrow ? openTree(entry.library) : hideSidebar((old) => !old))}
          manage={() =>
            guard(() => {
              if (d.raw !== undefined) change({ raw: undefined })
              cancel()
              invalidatePreview()
              setPanel('manage')
            })
          }
          reset={() => {
            cancel()
            invalidatePreview()
            setDialog('reset')
          }}
        />
        <div className="mat-frame">
          <aside
            id="mat-sidebar"
            className="mat-sidebar"
            aria-label={t('模型库', 'Model library')}
            hidden={!entry.sidebar}
          >
            <ModelTree
              {...tree}
              multiple={multi}
              targets={targets}
              pick={(id) => (multi ? toggle(id) : pickModel(id))}
            />
          </aside>
          <div className="mat-main">
            {narrow && (
              <div className="mat-panes" role="group" aria-label={t('工作区', 'Workspace')}>
                <button aria-pressed={pane === 'input'} onClick={() => switchPane('input')}>
                  {t('输入', 'Input')}
                </button>
                <button aria-pressed={pane === 'result'} onClick={() => switchPane('result')}>
                  {t('结果', 'Results')}
                  {runs.busy && ' · ' + t('运行中', 'Running')}
                </button>
              </div>
            )}
            <div className="mat-work" ref={workRef} data-multi={multi}>
              <div className="mat-compose" hidden={narrow && pane === 'result'}>
                {multi && (
                  <section className="mat-selection">
                    {hasCurrentOverlap(selections[mode] ?? [], selectedId) && (
                      <small role="status" className="mat-warn">
                        {t(
                          '当前表单与已选模型重复，只计一次。可通过「选择模型」调整目标。',
                          'The current form matches a selected model and counts once. Use Select models to adjust targets.',
                        )}
                      </small>
                    )}
                    <div className="mat-selected">
                      {activeTargets.map(({ id, label }) => (
                        <button
                          key={id}
                          disabled={runs.busy}
                          onClick={() => toggle(id)}
                          title={t(`移除 ${label}`, `Remove ${label}`)}
                          aria-label={t(`移除 ${label}`, `Remove ${label}`)}
                        >
                          <span>{label}</span>
                          <Glyph name="close" size={13} />
                        </button>
                      ))}
                      <button
                        className="mat-addTarget"
                        disabled={runs.busy}
                        onClick={() => openTree('targets')}
                      >
                        <Glyph name="plus" size={14} />
                        {t('选择模型', 'Select models')}
                      </button>
                    </div>
                    {mode === 'batch' && (
                      <div className="mat-numbers">
                        <label>
                          {t('每模型次数', 'Repeats')}
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={n || ''}
                            onChange={(e) => setN(+e.target.value)}
                          />
                        </label>
                        <label>
                          {t('并发数', 'Parallel')}
                          <input
                            type="number"
                            min={1}
                            max={4}
                            value={limit || ''}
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
                    <div className="mat-line mat-selectionMeta">
                      <label>
                        <input
                          type="checkbox"
                          checked={override}
                          onChange={(e) => setOverride(e.target.checked)}
                        />
                        {t('共用当前温度和输出上限', 'Share temperature and output limit')}
                      </label>
                      <span role="status" className={count === undefined ? 'mat-warn' : ''}>
                        {count === undefined
                          ? mode === 'compare'
                            ? t('请选择 2–4 个模型', 'Select 2–4 models')
                            : t('每批 1–100 次', '1–100 calls per batch')
                          : mode === 'batch'
                            ? t(
                                `${targets.length} 个模型 × ${n} 轮 = ${count} 次请求`,
                                `${targets.length} models × ${n} rounds = ${count} calls`,
                              )
                            : t(`${count} 次请求`, `${count} calls`)}
                      </span>
                    </div>
                  </section>
                )}
                <div className="mat-current" hidden={!usingDraft}>
                  <ConnectionBar
                    key={sourceKey}
                    t={t}
                    d={d}
                    lib={lib}
                    catalog={catalog}
                    models={models}
                    capacity={capacity}
                    openModels={entry.header ? () => openTree('models') : undefined}
                    busy={runs.busy}
                    waiting={waiting}
                    load={(next) => guard(() => load(next))}
                    change={change}
                    save={() =>
                      action(() => {
                        checkEditors('model')
                        guard(() => {
                          if (d.raw !== undefined) change({ raw: undefined })
                          cancel()
                          invalidatePreview()
                          setPanel('save')
                        })
                      })
                    }
                    discover={(detail) => void discover(detail)}
                    cancel={cancel}
                    probe={() => {
                      invalidatePreview()
                      setProbes([])
                      setError('')
                      setDialog('probe')
                    }}
                  />
                </div>
                {waiting && <progress />}
                <section className="mat-composer" key={key} data-raw={d.raw !== undefined}>
                  <div hidden={d.raw !== undefined}>
                    <PromptEditor
                      {...editor}
                      d={prompt}
                      en={en}
                      protectPrompt={form.protectText}
                      tools={templateTools}
                    />
                  </div>
                  <div className="mat-send">
                    {d.raw === undefined && (
                      <div className="mat-actions">
                        {!d.provider && usingDraft && (
                          <label className="mat-toggle">
                            <input
                              type="checkbox"
                              role="switch"
                              checked={d.params.stream}
                              onChange={(e) => change({ params: toggleStream(d.params, e.target.checked) })}
                            />
                            <i />
                            {t('流式', 'Stream')}
                          </label>
                        )}
                        {(usingDraft || override) && (
                          <button className="mat-flat" onClick={() => openParameters(true)}>
                            <Glyph name="settings" />
                            {t('参数', 'Parameters')}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="mat-actions mat-mainActions">
                      {!d.provider && usingDraft && (
                        <button className="mat-flat" disabled={runs.busy || waiting} onClick={openPreview}>
                          <Glyph name="code" />
                          {multi ? t('预览当前', 'Preview current') : t('预览请求', 'Preview')}
                        </button>
                      )}
                      {send}
                    </div>
                  </div>
                  <div hidden={!usingDraft && !override}>
                    <Advanced
                      {...editor}
                      allowRaw={!multi}
                      rawError={
                        Object.entries(errors).find(
                          ([name, message]) => name !== 'parameterIssue' && !!message,
                        )?.[1]
                      }
                      open={paramsOpen}
                      onOpenChange={openParameters}
                      onRaw={raw}
                      reset={() => {
                        set((old) => ({ ...old, params: defaults(en).params, timeout: 120, raw: undefined }))
                        resetInputs()
                      }}
                      efforts={known?.efforts}
                    />
                  </div>
                </section>
                {!dialog && alerts}
              </div>
              <div ref={resultsRef} className="mat-results" hidden={narrow && pane === 'input'}>
                <Results
                  key={runs.rows[0]?.id ?? mode}
                  {...runs}
                  t={t}
                  en={en}
                  clear={() => {
                    runs.clear()
                    switchPane('input')
                  }}
                />
              </div>
            </div>
            {narrow && pane === 'result' && (
              <div className="mat-bottomRun">
                <button onClick={() => switchPane('input')}>
                  <Glyph name="back" />
                  {t('返回输入', 'Input')}
                </button>
                {send}
              </div>
            )}
          </div>
        </div>
      </div>
      {dialog === 'reset' && (
        <Modal t={t} close={close} title={t('重置当前表单？', 'Reset the form?')}>
          <p>
            {t(
              '恢复默认模型和提示词，清空文本和 JSON 草稿、图片、原始请求及此模式的结果。已保存的配置和模板不会删除。',
              'Restore defaults and clear text and JSON drafts, images, the raw request and this mode’s results. Saved settings and templates are kept.',
            )}
          </p>
          <div className="mat-actions mat-end">
            <button autoFocus onClick={close}>
              {t('取消', 'Cancel')}
            </button>
            <button className="primary" onClick={resetForm}>
              {t('重置表单', 'Reset form')}
            </button>
          </div>
        </Modal>
      )}
      {(dialog === 'models' || dialog === 'targets') && (
        <Modal
          t={t}
          close={closeTree}
          title={
            choosingTargets
              ? t('选择测试模型', 'Select targets')
              : multi
                ? t('切换当前表单的模型', 'Switch current form model')
                : t('模型库', 'Model library')
          }
        >
          {alerts}
          {choosingTargets && (
            <label>
              <input
                type="checkbox"
                checked={picking.includes('current')}
                onChange={() => toggle('current', true)}
              />
              {t('当前表单', 'Current form')} · {displayName(d.model) || t('手填 API', 'Direct API')}
            </label>
          )}
          <ModelTree
            {...tree}
            popup
            multiple={choosingTargets}
            targets={choosingTargets ? picking : []}
            pick={(id) => (choosingTargets ? toggle(id, true) : pickModel(id))}
          />
          {choosingTargets && (
            <div className="mat-line">
              <small>
                {mode === 'compare'
                  ? t(`已选 ${picking.length} / 4`, `Selected ${picking.length} / 4`)
                  : t(`已选 ${picking.length} 个模型`, `${picking.length} selected`)}
              </small>
              <div className="mat-actions">
                <button onClick={closeTree}>{t('取消', 'Cancel')}</button>
                <button
                  className="primary"
                  onClick={() => {
                    setTargets(picking)
                    setError('')
                    close()
                    switchPane('input')
                  }}
                >
                  {t('确定', 'Apply')}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
      {panel && (
        <LibraryDialog
          t={t}
          en={en}
          panel={panel}
          close={close}
          lib={lib}
          d={d}
          info={known}
          activeCapacity={capacity}
          refresh={refresh}
          load={(next) => {
            if (panel === 'manage') setMode('quick')
            load(next, false, panel === 'manage' ? 'quick' : mode)
          }}
          template={preset}
          onTemplateSaved={setSavedTemplate}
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
                    dirty()
                    setLookup(listMatch(known, [m], m.id))
                    setError('')
                    touched.current = true
                  })
                }}
              >
                <b>{displayName(m.id)}</b>
                <small>
                  {[
                    m.name && m.name !== m.id && displayName(m.name),
                    m.context && `${m.context.toLocaleString('en-US')} tokens`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'info' && (
        <ModelInfoDialog
          t={t}
          model={d.model}
          lookup={lookup}
          saved={savedMetadata(d, lib)}
          persistent={!!storedTarget}
          waiting={waiting}
          error={detailError}
          refresh={() => void discover(true)}
          apply={applyContext}
          reload={reloadContext}
          close={() => {
            cancel()
            close()
          }}
        />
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
          <div className="mat-actions mat-end">
            <button
              className="primary"
              disabled={!probes.length || runs.busy || waiting}
              onClick={() => submit(probes)}
            >
              {t('核对测试请求', 'Review requests')} · {probes.length}
            </button>
          </div>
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
              {j.draft.images.length > 0 && (
                <small>
                  {j.draft.images.length} {t('张图片', 'images')}
                </small>
              )}
              <details>
                <summary>{t('参数', 'Parameters')}</summary>
                <pre>{JSON.stringify(j.params, null, 2)}</pre>
              </details>
            </div>
          ))}
          <div className="mat-actions mat-confirmActions">
            <button onClick={close}>{t('取消', 'Cancel')}</button>
            <button
              className="primary"
              onClick={() => {
                close()
                launch(plan)
              }}
            >
              {t('确认发送', 'Confirm and send')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
