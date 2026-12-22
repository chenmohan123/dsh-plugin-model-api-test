import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Outcome } from '../src/shared/types.ts'
import type { Row } from '../src/client/state.ts'
import * as ui from '../src/client/reasoning.ts'

const empty: Row = {
  id: 'a',
  target: 'alpha',
  label: 'A',
  address: '',
  start: 0,
  expectOK: false,
  managed: false,
  text: '',
  reasoning: '',
  events: '',
}
const outcome: Outcome = {
  status: 'success',
  text: 'OK',
  reasoning: 'summary',
  duration: 5200,
  usage: {},
  streamed: true,
  first: 320,
  answer: 4800,
}
const reason = { type: 'reasoning' as const, value: 'summary' }
const answer = { type: 'text' as const, value: 'OK' }

test('only actual reasoning opens the section, and empty answer chunks do not close it', () => {
  const raw = ui.streamProgress(empty, { type: 'raw', value: 'data' }, 12)
  const blank = ui.streamProgress(raw, { type: 'reasoning', value: '  \n' }, 30)
  assert.equal(ui.reasoningView(blank, 50), undefined)
  const thinking = ui.streamProgress(blank, reason, 320)
  const waiting = ui.streamProgress(thinking, { type: 'text', value: ' \n' }, 1000)
  const shown = ui.reasoningView(waiting, 1320)
  assert.equal(shown?.phase, 'thinking')
  assert.equal(shown?.expanded, true)
  assert.equal(shown?.follow, true)
  assert.equal(shown?.elapsed, 1000)
  assert.equal(ui.reasoningView(waiting, 100)?.elapsed, 0)
  assert.equal(waiting.events, 'data')
  assert.equal(ui.reasoningView(ui.streamProgress(empty, answer, 50), 60), undefined)
})

test('copy answer is unavailable for blank deltas, but real answers keep their original spacing', () => {
  const active = ui.streamProgress(empty, reason, 100)
  const blank = ui.streamProgress(active, { type: 'text', value: ' \n\t' }, 200)
  assert.equal(ui.answerText(blank), '')
  assert.equal(ui.answerText({ ...blank, outcome: { ...outcome, text: '\n  ' } }), '')
  const withText = ui.streamProgress(blank, { type: 'text', value: ' OK  \n' }, 400)
  assert.equal(ui.answerText(withText), ' \n\t OK  \n')
  assert.equal(ui.answerText({ ...withText, outcome }), 'OK')
})

test('first visible answer freezes elapsed time before the run ends, even when frames coalesce', () => {
  const started = ui.streamProgress(empty, reason, 320)
  const revised = ui.streamProgress(started, { ...reason, value: 'updated', replace: true }, 2200)
  const answered = ui.streamProgress(revised, answer, 4800)
  const live = ui.reasoningView(ui.streamProgress(answered, answer, 4900), 5000)
  assert.equal(live?.content, 'updated')
  assert.equal(live?.elapsed, 4480)
  assert.equal(live?.expanded, false)
  assert.equal(live?.phase, 'complete')
  assert.equal(live?.follow, false)
  assert.equal(
    ui.reasoningView({ ...answered, outcome: { ...outcome, first: 350, answer: 4790 } }, 9000)?.elapsed,
    4440,
  )
  assert.equal(ui.reasoningView({ ...empty, outcome }, 9000)?.elapsed, 4480)
  assert.equal(ui.reasoningView(ui.streamProgress(started, answer, 320), 400)?.elapsed, 0)
})

test('late reasoning cannot restart the clock or reopen the section after the answer', () => {
  const late = ui.streamProgress(ui.streamProgress(empty, answer, 110), reason, 230)
  assert.equal(ui.reasoningView(late, 550)?.expanded, false)
  assert.equal(ui.reasoningView(late, 550)?.elapsed, undefined)
  assert.equal(
    ui.reasoningView({ ...late, outcome: { ...outcome, first: 110, answer: 110 } }, 600)?.elapsed,
    undefined,
  )
})

test('scrolling up pauses follow and protects the reader as the answer starts; returning to the bottom resumes', () => {
  const active = ui.streamProgress(empty, reason, 100)
  const paused = ui.scrollReading({}, 26, 240, 100, true)
  assert.equal(paused.top, 26)
  assert.equal(ui.reasoningView(active, 230, paused)?.follow, false)
  const answered = ui.streamProgress(active, answer, 330)
  assert.equal(ui.reasoningView(answered, 480, paused)?.expanded, true)
  const resumed = ui.scrollReading(paused, 139.5, 240, 100, true)
  assert.equal(ui.reasoningView(active, 300, resumed)?.follow, true)
  assert.equal(ui.reasoningView(answered, 480, resumed)?.expanded, false)
  const readEnd = ui.scrollReading(paused, 140, 240, 100, false)
  assert.equal(ui.reasoningView(answered, 600, readEnd)?.expanded, true)
})

test('manual fold, open and reading positions persist independently for each comparison row', () => {
  const active = { ...empty, ...ui.streamProgress(empty, reason, 120) }
  const rows = [active, { ...active, id: 'b', target: 'beta' }]
  const closed = ui.updateReading(rows, 'a', { open: false })
  assert.equal(ui.reasoningView(closed[0], 200, closed[0].reading)?.expanded, false)
  assert.equal(ui.reasoningView(closed[1], 200, closed[1].reading)?.expanded, true)
  const viewing = ui.updateReading(closed, 'b', { open: true, top: 12 })
  assert.equal(viewing[0], closed[0])
  assert.equal(viewing[1].reading?.top, 12)
  const finished = ui.streamProgress(viewing[1], answer, 220)
  assert.equal(ui.reasoningView(finished, 350, viewing[1].reading)?.expanded, true)
  assert.equal(ui.reasoningView({ ...empty, outcome }, 5200, { open: true })?.expanded, true)
  assert.equal(ui.reasoningView({ ...empty, outcome }, 5200)?.expanded, false)
  assert.equal(ui.reasoningView(active, 300)?.expanded, true)
})

test('stops and stream errors preserve partial reasoning, without presenting total latency as thinking time', () => {
  const partial = ui.streamProgress(empty, reason, 320)
  for (const status of ['timeout', 'interrupted', 'failed', 'cancelled', 'truncated'] as const) {
    const stopped = { ...partial, outcome: { ...outcome, status, text: '', answer: undefined, reasoning: '' } }
    const info = ui.reasoningView(stopped, 9200)
    assert.equal(info?.content, 'summary')
    assert.equal(info?.expanded, true)
    assert.equal(info?.phase, 'interrupted')
    assert.equal(info?.elapsed, undefined)
    assert.equal(ui.reasoningView(stopped, 9200, { open: false })?.expanded, false)
  }
})

test('non-streaming summaries are folded and missing timing or token-only data is never invented', () => {
  const once = { ...empty, outcome: { ...outcome, streamed: false, first: undefined, answer: undefined } }
  assert.equal(ui.reasoningView(once, 6000)?.expanded, false)
  assert.equal(ui.reasoningView(once, 6000)?.elapsed, undefined)
  assert.equal(ui.reasoningView(once, 6000)?.phase, 'summary')
  assert.equal(
    ui.reasoningView({ ...empty, outcome: { ...outcome, reasoning: ' ', usage: { reasoning: 123 } } }, 6000),
    undefined,
  )
  assert.equal(
    ui.reasoningView({ ...empty, outcome: { ...outcome, answer: undefined, text: '', tools: [{}] } }, 6000)
      ?.expanded,
    false,
  )
})

test('completed reasoning restores the reading position after changing tabs, including the bottom and first line', () => {
  const reopened = ui.scrollReading({ open: true }, 140, 240, 100, false)
  assert.equal(reopened.top, 140)
  const atTop = ui.scrollReading(reopened, 0, 240, 100, false)
  assert.equal(atTop.top, 0)
  assert.equal(ui.scrollReading(atTop, 0, 0, 0, false), atTop)
  assert.equal(ui.reasoningView({ ...empty, outcome }, 8000, atTop)?.expanded, true)
})

test('a manually expanded stream restores its tail when revisited after the first answer', () => {
  const live = ui.streamProgress(empty, reason, 100)
  const paused = ui.scrollReading({ open: true }, 14, 300, 100, true)
  const resumed = ui.scrollReading(paused, 200, 300, 100, true)
  assert.equal(ui.reasoningView(live, 150, resumed)?.follow, true)
  const finished = ui.streamProgress(ui.streamProgress(live, reason, 200), answer, 300)
  const revisited = ui.reasoningView(finished, 400, resumed)
  assert.equal(revisited?.expanded, true)
  assert.equal(revisited?.follow, false)
  assert.equal(resumed.top, 'end')
  assert.equal(ui.scrollReading(resumed, 480, 580, 100, false), resumed)
  assert.equal(ui.scrollReading(resumed, 12, 580, 100, false).top, 12)
  const automatic = ui.scrollReading({}, 200, 300, 100, true)
  assert.equal(ui.reasoningView(finished, 400, automatic)?.expanded, false)
})

test('the statistics value and the header agree without displaying a live timer for a partial interval', () => {
  const clock = ui.reasoningTime(ui.reasoningView({ ...empty, outcome }, 8000))
  assert.equal(clock, '4.48 s')
  const once = ui.reasoningView({ ...empty, outcome: { ...outcome, streamed: false } }, 8000)
  assert.equal(ui.reasoningTime(once), undefined)
  assert.equal(ui.reasoningTime(undefined), undefined)
  const live = ui.streamProgress(empty, reason, 500)
  assert.equal(ui.reasoningTime(ui.reasoningView(live, 640)), '0.1 s')
})
