import { appendPiece } from '../shared/jobs.ts'
import type { Outcome, Piece } from '../shared/types.ts'
import { seconds } from './resultState.ts'

export interface Reading {
  // Undefined lets the stream control disclosure. A top of zero is a real reading position.
  open?: boolean
  top?: number | 'end'
}

export interface StreamView {
  text: string
  reasoning: string
  events: string
  reasoningAt?: number
  answerAt?: number
}

export function streamProgress(view: StreamView, piece: Piece, now: number): StreamView {
  const next = appendPiece(view, piece)
  // Record order before the animation frame combines multiple deltas. Some APIs publish a late summary.
  if (view.answerAt === undefined && piece.type !== 'raw' && /\S/.test(piece.value)) {
    if (piece.type === 'text') next.answerAt = now
    else next.reasoningAt ??= now
  }
  return next
}

export function updateReading<T extends { id: string }>(
  rows: T[],
  id: string,
  reading: Reading,
): (T & { reading?: Reading })[] {
  return rows.map((row) => (row.id === id ? { ...row, reading } : row))
}

export function scrollReading(
  reading: Reading,
  top: number,
  height: number,
  viewport: number,
  thinking: boolean,
): Reading {
  if (!viewport) return reading
  const atEnd = height - viewport - top <= 2
  if (atEnd && reading.top === 'end') return reading
  if (!thinking) return reading.top === top ? reading : { open: true, top }
  if (!atEnd) return reading.top === top ? reading : { ...reading, top }
  // A manually opened panel survives the transition to the answer. Its tail moves as more text arrives.
  if (reading.open) return { open: true, top: 'end' }
  return reading.top === undefined ? reading : { open: reading.open }
}

type Result = StreamView & { outcome?: Outcome }
export function answerText(row: Result) {
  const text = row.outcome?.text ?? row.text
  return /\S/.test(text) ? text : ''
}
export function reasoningTime(view: ReturnType<typeof reasoningView>): string | undefined {
  if (view?.elapsed === undefined) return
  return view.phase === 'thinking' ? `${(view.elapsed / 1000).toFixed(1)} s` : seconds(view.elapsed)
}
export function reasoningView(row: Result, now: number, reading: Reading = {}) {
  const { outcome: o, reasoningAt, answerAt } = row
  const content = o?.reasoning || row.reasoning
  if (!/\S/.test(content)) return

  const answered = answerAt !== undefined || !!answerText(row)
  const thinking = !o && !answered
  const interrupted = !!o && !answered && o.streamed !== false && o.status !== 'success'
  let elapsed: number | undefined
  if (thinking && reasoningAt !== undefined) elapsed = Math.max(0, now - reasoningAt)
  else if (answered && o?.streamed !== false) {
    // The host uses a monotonic clock. Prefer its first-content to first-answer interval once available.
    if (o?.first !== undefined && o.answer !== undefined && o.answer > o.first) elapsed = o.answer - o.first
    else if (reasoningAt !== undefined && answerAt !== undefined) elapsed = Math.max(0, answerAt - reasoningAt)
  }
  const expanded = reading.open ?? (thinking || interrupted || reading.top !== undefined)
  return {
    content,
    expanded,
    elapsed,
    phase: thinking ? 'thinking' : interrupted ? 'interrupted' : elapsed !== undefined ? 'complete' : 'summary',
    follow: thinking && expanded && typeof reading.top !== 'number',
  } as const
}
