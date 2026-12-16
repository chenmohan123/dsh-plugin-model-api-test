import * as React from 'react'
import { appendPiece, schedule, updateRun } from '../shared/jobs.ts'
import type { Draft, Outcome, Piece, Probe, Translate } from '../shared/types.ts'
import { call } from './api.ts'
import { destination, type Row } from './state.ts'

export interface Job {
  target: string
  label: string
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

export function useRuns(t: Translate) {
  const [rows, setRows] = React.useState<Row[]>([])
  const [busy, setBusy] = React.useState(false),
    [now, setNow] = React.useState(0)
  const [batch, setBatch] = React.useState(false)
  const active = React.useRef<AbortController | null>(null)
  const controls = React.useRef(new Map<string, AbortController>())
  const clear = React.useCallback(() => {
    active.current?.abort()
    active.current = null
    controls.current.clear()
    setRows([])
    setBusy(false)
  }, [])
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
      address: destination(j.draft),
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
    setRows(initial)
    setBusy(true)
    setBatch(plan.batch)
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
            update({ skipped: true })
            return
          }
          const signal = AbortSignal.any([group.signal, local.signal])
          const start = Date.now()
          update({ start })
          let view = { text: '', reasoning: '', events: '' },
            frame = 0
          const progress = (piece: Piece) => {
            if (plan.batch) return
            view = appendPiece(view, piece)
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
    rows,
    busy,
    now,
    batch,
    start,
    clear,
    stop: (id?: string) => (id ? controls.current.get(id)?.abort() : active.current?.abort()),
  }
}
