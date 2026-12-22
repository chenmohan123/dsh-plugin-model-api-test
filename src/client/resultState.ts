import { stats } from '../shared/jobs.ts'
import type { Draft, Outcome, Translate } from '../shared/types.ts'
import type { Row } from './state.ts'
import { displayName } from './sources.ts'
import { routeSummary } from './routeSummary.ts'

export const seconds = (v?: number) =>
  v == null ? '—' : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`

export function resultStatus({ outcome, skipped, start, probe, expectOK }: Row, t: Translate) {
  const titles = {
    success: t('调用成功', 'Success'),
    failed: t('调用失败', 'Failed'),
    cancelled: t('已停止', 'Stopped'),
    timeout: t('请求超时', 'Timeout'),
    refused: t('已拒绝', 'Refused'),
    truncated: t('已截断', 'Truncated'),
    interrupted: t('异常中断', 'Interrupted'),
  }
  if (outcome) {
    const { status, verdict, text } = outcome
    if (status === 'cancelled') return { label: titles[status], tone: 'muted' }
    if (verdict === 'unsupported') return { label: t('不支持', 'Unsupported'), tone: 'bad' }
    if (status !== 'success') return { label: titles[status], tone: status === 'truncated' ? 'warn' : 'bad' }
    if (expectOK && text.trim() !== 'OK') return { label: t('与预期不同', 'Unexpected reply'), tone: 'warn' }
    if (probe || verdict)
      return verdict === 'observed'
        ? { label: t('已验证', 'Observed'), tone: 'ok' }
        : { label: t('无法判定', 'Inconclusive'), tone: 'warn' }
    return { label: expectOK ? t('符合预期', 'Matched OK') : titles.success, tone: 'ok' }
  }
  if (skipped) return { label: t('未开始', 'Skipped'), tone: 'muted' }
  if (start != null) return { label: t('生成中', 'Running'), tone: 'busy' }
  return { label: t('排队中', 'Queued'), tone: 'muted' }
}

export function metrics({ outcome: o, start }: Row, now: number) {
  return {
    elapsed: seconds(o?.duration ?? (start != null ? Math.max(0, now - start) : undefined)),
    answer: seconds(o?.answer),
    speed: o?.speed ? `${o.speed.toFixed(1)} tok/s` : '—',
    tokens: o?.usage.total ?? '—',
  }
}

export function groupResults(rows: Row[], batch: boolean) {
  if (!batch) return rows.map((r) => [r])
  return Array.from(new Set(rows.map((r) => r.target)), (id) => rows.filter((r) => r.target === id))
}

export function detailAddress(draft: Draft) {
  return draft.provider ? `DSH · ${displayName(draft.provider)}` : (routeSummary(draft)?.address ?? '')
}

export function resultPanel(rows: Row[], batch: boolean, selected: string) {
  const groups = groupResults(rows, batch)
  const group = groups.find((g) => g[0].id === selected) ?? groups[0]
  const row = group?.[0]
  const split = !!row && (batch || !!row.probe || rows.length > 1)
  // A batch represents several responses, not the status of its first request.
  const http = split && !batch ? httpStatus(row) : undefined
  // Two accounts can use the same endpoint. Keep the connection label when the short name is ambiguous.
  const ambiguous =
    split &&
    !row.probe &&
    groups.some(
      ([other]) => other.id !== row.id && other.modelName === row.modelName && other.address === row.address,
    )
  const name = ambiguous ? row.label : (row?.modelName ?? row?.label)
  return { groups, group, row, split, name, http }
}

export function httpStatus(row: Row) {
  const code = row.outcome?.http
  if (row.managed || !code) return
  return { code, tone: code >= 200 && code < 300 ? 'ok' : 'bad' }
}

export function pendingRows(rows: Row[]) {
  return rows.filter((r) => !r.skipped && !r.outcome)
}

export function batchSummary(rows: Row[]) {
  const done = rows.flatMap((r) => (r.outcome ? [r.outcome] : []))
  const s = stats(done)
  const rate = (n: number) => (s.completed ? `${((100 * n) / s.completed).toFixed(1)}%` : '—')
  return {
    ...s,
    started: rows.filter((r) => r.start != null).length,
    skipped: rows.filter((r) => r.skipped).length,
    failed: done.filter((o) => ['failed', 'refused', 'interrupted'].includes(o.status)).length,
    truncated: done.filter((o) => o.status === 'truncated').length,
    timeout: done.filter((o) => o.status === 'timeout').length,
    successRate: rate(s.success),
    matchRate: rows[0]?.expectOK ? rate(s.matches) : undefined,
  }
}

export function responseText(o: Outcome) {
  return o.raw ?? JSON.stringify({ ...o, headers: undefined, request: undefined }, null, 2)
}
export function followAnswer(tab: string, follow: boolean, done: boolean) {
  return tab === 'answer' && follow && !done
}
