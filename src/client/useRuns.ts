import * as React from 'react'
import { schedule, updateRun } from '../shared/jobs.ts'
import type { Draft, Outcome, Piece, Probe, Translate } from '../shared/types.ts'
import { call } from './api.ts'
import { destination, type Row, type TestMode } from './state.ts'
import { detailAddress } from './resultState.ts'
import { setRun, skipPending, stopJob, type Runs } from './consoleState.ts'
import { streamProgress, updateReading, type Reading, type StreamView } from './reasoning.ts'

export interface Job {
  target: string
  label: string
  modelName: string
  draft: Draft
  probe?: Probe
  expectOK: boolean
}
export interface Plan {
  jobs: Job[]
  batch: boolean
  concurrency: number
  interval: number
}

export function useRuns(t: Translate, mode: TestMode, signature: string) {
  const [runs, setRuns] = React.useState<Runs>({})
  const current = runs[mode]
  const [busy, setBusy] = React.useState(false),
    [now, setNow] = React.useState(0)
  const active = React.useRef<AbortController | null>(null)
  const controls = React.useRef(new Map<string, AbortController>())
  const clear = React.useCallback(() => {
    if (!active.current) setRuns((old) => setRun(old, mode, undefined))
  }, [mode])
  function setRows(update: (rows: Row[]) => Row[]) {
    setRuns((old) => {
      const snapshot = old[mode]
      if (!snapshot) return old
      return setRun(old, mode, { ...snapshot, rows: update(snapshot.rows) })
    })
  }
  function stop(id?: string) {
    if (!active.current) return
    if (id) stopJob(active.current, controls.current, id)
    else active.current.abort()
    setRows((rows) => skipPending(rows, id))
  }
  React.useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  React.useEffect(() => {
    if (!busy) return
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [busy])
  async function start(plan: Plan) {
    if (active.current) return
    const group = new AbortController()
    active.current = group
    const initial: Row[] = plan.jobs.map((j) => ({
      target: j.target,
      label: j.label,
      modelName: j.modelName,
      address: plan.batch || j.probe || plan.jobs.length > 1 ? detailAddress(j.draft) : destination(j.draft),
      id: crypto.randomUUID(),
      text: '',
      reasoning: '',
      events: '',
      expectOK: j.expectOK,
      managed: !!j.draft.provider,
      probe: j.probe,
    }))
    controls.current = new Map(initial.map((r) => [r.id, new AbortController()]))
    setNow(Date.now())
    setRuns((old) => setRun(old, mode, { rows: initial, batch: plan.batch, signature }))
    setBusy(true)
    const stale = new Set<string>()
    try {
      await schedule(
        initial.map((row, i) => ({ row, job: plan.jobs[i] })),
        plan.concurrency,
        plan.interval,
        group.signal,
        async ({ row, job }) => {
          const { id } = row
          const update = (patch: Partial<Row>) => {
            if (active.current === group) setRows((old) => updateRun(old, id, patch))
          }
          const local = controls.current.get(id)
          if (!local || local.signal.aborted || stale.has(job.target)) {
            controls.current.delete(id)
            update({ skipped: true })
            return
          }
          const signal = AbortSignal.any([group.signal, local.signal])
          const start = Date.now()
          update({ start })
          let view: StreamView = { text: '', reasoning: '', events: '' },
            frame = 0
          const progress = (piece: Piece) => {
            if (plan.batch) return
            view = streamProgress(view, piece, Date.now())
            if (!frame)
              frame = requestAnimationFrame(() => {
                frame = 0
                update(view)
              })
          }
          let outcome: Outcome
          try {
            outcome = await call(id, job.draft, job.probe, signal, progress)
          } catch (e) {
            const message = String((e as Error).message)
            if (!signal.aborted && /revision|changed|已变|重新|stale|配置.{0,4}更新/i.test(message))
              stale.add(job.target)
            outcome = {
              text: view.text,
              reasoning: view.reasoning,
              usage: {},
              duration: Date.now() - start,
              status: signal.aborted ? 'cancelled' : 'failed',
              error: signal.aborted ? undefined : message || t('请求失败', 'Request failed'),
            }
          } finally {
            cancelAnimationFrame(frame)
            controls.current.delete(id)
            if (controls.current.size && [...controls.current.values()].every((ctrl) => ctrl.signal.aborted))
              group.abort()
          }
          if (plan.batch) {
            outcome = {
              ...outcome,
              text: outcome.text.trim() === 'OK' ? 'OK' : '',
              reasoning: '',
              request: undefined,
              headers: undefined,
              raw: undefined,
              tools: undefined,
            }
          }
          update({ ...view, outcome })
        },
      )
    } finally {
      if (active.current === group) {
        setRows((old) => old.map((r) => (r.outcome ? r : { ...r, skipped: true })))
        active.current = null
        controls.current.clear()
        setBusy(false)
      }
    }
  }
  return {
    rows: current?.rows ?? [],
    previous: !!current && current.signature !== signature,
    busy,
    now,
    batch: current?.batch ?? mode === 'batch',
    start,
    clear,
    stop,
    onReading: (id: string, reading: Reading) => setRows((rows) => updateReading(rows, id, reading)),
  }
}
