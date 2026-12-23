import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Outcome, Translate } from '../src/shared/types.ts'
import { defaults } from '../src/shared/defaults.ts'
import type { Row } from '../src/client/state.ts'
import { tokenUsage } from '../src/client/tokenUsage.ts'
import {
  batchSummary,
  detailAddress,
  groupResults,
  metrics,
  pendingRows,
  responseText,
  resultPanel,
  resultStatus,
  followAnswer,
} from '../src/client/resultState.ts'

const zh: Translate = (z) => z
const en: Translate = (_, e) => e
test('stream updates never move a user reading events, stats or older answer text', () => {
  assert.equal(followAnswer('answer', true, false), true)
  assert.equal(followAnswer('answer', false, false), false)
  assert.equal(followAnswer('answer', true, true), false)
  assert.equal(followAnswer('debug', true, false), false)
  assert.equal(followAnswer('stats', true, false), false)
})
const success: Outcome = {
  status: 'success',
  http: 200,
  text: ' OK\n',
  reasoning: '',
  usage: { total: 14 },
  duration: 360,
}
const row: Row = {
  id: 'one',
  target: 'A',
  label: 'Model',
  address: 'https://example.test',
  text: '',
  reasoning: '',
  events: '',
  managed: false,
  expectOK: true,
}

test('HTTP 200 does not override an OK mismatch, a protocol failure or cancellation', () => {
  const unexpected = { ...row, outcome: { ...success, text: 'ok' } }
  assert.deepEqual(resultStatus(unexpected, zh), { tone: 'warn', label: '与预期不同' })
  assert.equal(resultStatus({ ...unexpected, expectOK: false }, en).tone, 'ok')
  assert.deepEqual(resultStatus({ ...row, outcome: success }, zh), { tone: 'ok', label: '符合预期' })
  for (const status of ['failed', 'refused', 'interrupted', 'timeout'] as const) {
    assert.equal(resultStatus({ ...row, outcome: { ...success, status } }, zh).tone, 'bad')
  }
  assert.equal(resultStatus({ ...row, outcome: { ...success, status: 'truncated' } }, zh).tone, 'warn')
  assert.deepEqual(resultStatus({ ...row, outcome: { ...success, status: 'cancelled' } }, en), {
    tone: 'muted',
    label: 'Stopped',
  })
})

test('capability checks report evidence, not just transport or call success', () => {
  const probe: Row = { ...row, probe: 'tools', expectOK: false }
  for (const verdict of [undefined, 'unknown']) {
    assert.deepEqual(resultStatus({ ...probe, outcome: { ...success, verdict } }, zh), {
      tone: 'warn',
      label: '无法判定',
    })
  }
  assert.deepEqual(resultStatus({ ...probe, outcome: { ...success, verdict: 'observed' } }, en), {
    tone: 'ok',
    label: 'Observed',
  })
  const failure: Outcome = { ...success, http: 400, status: 'failed' }
  assert.equal(
    resultStatus({ ...probe, outcome: { ...failure, verdict: 'unsupported' } }, en).label,
    'Unsupported',
  )
  assert.equal(resultStatus({ ...probe, outcome: { ...failure, verdict: 'unknown' } }, en).tone, 'bad')
})

test('separate a skipped call from the queue and clamp live time until the next clock tick', () => {
  const skipped = { ...row, skipped: true }
  const started = { ...row, start: 200 }
  assert.equal(resultStatus(row, zh).label, '排队中')
  assert.equal(resultStatus(skipped, zh).label, '未开始')
  assert.equal(resultStatus(started, zh).tone, 'busy')
  assert.equal(metrics(skipped, 250).elapsed, '—')
  assert.equal(metrics(started, 175).elapsed, '0 ms')
  assert.equal(metrics(started, 1500).elapsed, '1.30 s')
})

test('the first answer can trail reasoning; missing measurements are not zero', () => {
  const outcome = { ...success, first: 20, answer: 51, speed: 10.37, usage: { total: 0 } }
  assert.deepEqual(metrics({ ...row, outcome }, 9999), {
    elapsed: '360 ms',
    answer: '51 ms',
    speed: '10.4 tok/s',
    tokens: 0,
  })
  assert.deepEqual(metrics({ ...row, outcome: { ...success, usage: {} } }, 9999), {
    elapsed: '360 ms',
    answer: '—',
    speed: '—',
    tokens: '—',
  })
})

test('quick metrics split input and output, group digits and leave cache and reasoning inside their parent counts', () => {
  const usage = { input: 1933, cached: 1024, cacheWrite: 0, output: 30, reasoning: 9, total: 1963 }
  const { summary, details } = tokenUsage({ usage }, zh)
  assert.deepEqual(
    summary.map(({ label, value }) => [label, value]),
    [
      ['输入', '1,933'],
      ['输出', '30'],
    ],
  )
  assert.deepEqual(
    details.map((item) => item.value),
    ['1,933', '1,024', '0', '30', '9', '1,963'],
  )
})

test('total-only, one-sided and absent samples never guess a split or lose a zero', () => {
  const summary = (usage: Outcome['usage']) =>
    tokenUsage({ usage }, en).summary.map((item) => [item.key, item.value])
  assert.deepEqual(summary({ total: 12580 }), [['total', '12,580']])
  assert.deepEqual(summary({ total: 0 }), [['total', '0']])
  assert.deepEqual(summary({ total: 12580, output: 0 }), [
    ['input', undefined],
    ['output', '0'],
  ])
  assert.deepEqual(summary({ input: 0 }), [
    ['input', '0'],
    ['output', undefined],
  ])
  assert.deepEqual(summary({}), [
    ['input', undefined],
    ['output', undefined],
  ])
  assert.deepEqual(
    tokenUsage(undefined, zh).details.filter((item) => item.value != null),
    [],
  )
})

test('the hover breakdown hides absent fields but statistics retain placeholders and the reported total', () => {
  const usage = { input: 12580, output: 0, cached: 0, total: 13000 }
  const view = tokenUsage({ usage }, en)
  assert.deepEqual(
    view.reported.map((field) => field.key),
    ['input', 'cached', 'output', 'total'],
  )
  assert.deepEqual(view.statistics, [
    ['Input tokens', '12,580'],
    ['Cache read', '0'],
    ['Cache write', '—'],
    ['Output tokens', '0'],
    ['Reasoning', '—'],
    ['Total tokens', '13,000'],
  ])
  assert.deepEqual(tokenUsage({ usage: {} }, zh).reported, [])
})

test('total-only rows have an explicit unit and partial coverage is preserved when copying statistics', () => {
  const batch = batchSummary([
    { ...row, outcome: { ...success, usage: { total: 1963 } } },
    { ...row, outcome: { ...success, usage: {} } },
  ])
  const view = tokenUsage(batch, zh)
  assert.equal(view.summary[0].label, 'Tokens')
  assert.deepEqual(view.statistics.at(-1), ['总用量', '1,963 (仅 1/2 次)'])
  assert.deepEqual(view.statistics[0], ['输入 Token', '—'])
  assert.deepEqual(view.statistics[3], ['输出 Token', '—'])
  assert.equal(tokenUsage({ usage: { input: 0, output: 0, total: 0 } }, zh).summary.length, 2)
})

test('table token cells keep a total-only value across both columns and expose partial sums beside the number', () => {
  const total = tokenUsage({ usage: { total: 12580 } }, zh)
  assert.deepEqual(
    total.cells?.map(({ label, value, colSpan }) => [label, value, colSpan]),
    [['Tokens', '12,580', 2]],
  )
  const split = tokenUsage({ usage: { input: 0, output: 30 } }, en)
  assert.deepEqual(
    split.cells?.map(({ key, value, colSpan }) => [key, value, colSpan]),
    [
      ['input', '0', 1],
      ['output', '30', 1],
    ],
  )
  const batch = batchSummary([
    { ...row, outcome: { ...success, usage: { input: 100, output: 20 } } },
    { ...row, outcome: { ...success, usage: {} } },
  ])
  assert.deepEqual(
    tokenUsage(batch, zh).cells?.map(({ value, partial }) => [value, partial]),
    [
      ['100', '仅 1/2 次'],
      ['20', '仅 1/2 次'],
    ],
  )
})

test('group by target only for batches; keep repeated rounds and probe rows in plan order', () => {
  const next = { ...row, id: 'two', target: 'B' }
  const secondRound = { ...row, id: 'three', skipped: true }
  const rows = [row, next, secondRound]
  assert.deepEqual(groupResults(rows, true), [[row, secondRound], [next]])
  assert.deepEqual(groupResults(rows, false), [[row], [next], [secondRound]])
  assert.deepEqual(groupResults([], true), [])
})

test('only comparisons, probes and nonempty batches have a separate execution detail card', () => {
  assert.equal(resultPanel([], false, '').split, false)
  assert.equal(resultPanel([], true, '').split, false)
  assert.equal(resultPanel([row], false, '').split, false)
  assert.equal(resultPanel([{ ...row, probe: 'tools' }], false, '').split, true)
  assert.equal(resultPanel([row], true, '').split, true)
  assert.equal(resultPanel([row, { ...row, id: 'two' }], false, '').split, true)
})

test('comparison detail follows the picked ID through stream updates and never parses a dotted model label', () => {
  const first = { ...row, modelName: 'Alpha · 7B', label: 'Alpha · 7B · East', outcome: success }
  const second = {
    ...row,
    id: 'two',
    target: 'B',
    modelName: 'Beta',
    label: 'Beta · West',
    address: 'https://west.test',
    start: 42,
  }
  const initial = resultPanel([first, second], false, 'old run')
  assert.equal(initial.row, first)
  assert.equal(initial.name, 'Alpha · 7B')
  assert.deepEqual(initial.http, { code: 200, tone: 'ok' })
  const running = resultPanel([first, second], false, 'two')
  assert.equal(running.row, second)
  assert.equal(running.name, 'Beta')
  assert.equal(running.row?.address, 'https://west.test')
  assert.equal(running.http, undefined)
  const finished = { ...second, outcome: { ...success, status: 'failed' as const, http: 429 } }
  const selected = resultPanel([first, finished], false, 'two')
  assert.equal(selected.group, selected.groups[1])
  assert.equal(selected.row, finished)
  assert.deepEqual(selected.http, { code: 429, tone: 'bad' })
})

test('identical model names and endpoints keep the selected connection visible in comparison and batch details', () => {
  const dev = { ...row, modelName: 'Demo · 7B', label: 'Demo · 7B · 开发' }
  const prod = { ...dev, id: 'two', target: 'B', label: 'Demo · 7B · 生产' }
  for (const batch of [false, true]) {
    assert.equal(resultPanel([dev, prod], batch, 'one').name, 'Demo · 7B · 开发')
    assert.equal(resultPanel([dev, prod], batch, 'two').name, 'Demo · 7B · 生产')
  }
  const repeat = { ...dev, id: 'repeat' }
  assert.equal(resultPanel([dev, repeat], true, 'one').name, 'Demo · 7B')
  const probes: Row[] = [
    { ...dev, probe: 'connect' },
    { ...prod, probe: 'tools' },
  ]
  assert.equal(resultPanel(probes, false, 'two').name, 'Demo · 7B')
})

test('execution details show the resolved request path, without query or path credentials or invented DSH URLs', () => {
  const draft = { ...defaults(), model: 'model', url: 'https://demo.test/v1' }
  assert.equal(detailAddress(draft), 'https://demo.test/v1/chat/completions')
  assert.equal(detailAddress({ ...draft, protocol: 'responses' }), 'https://demo.test/v1/responses')
  assert.equal(
    detailAddress({ ...draft, key: 'sample-only', url: 'https://demo.test/sample-only/v1?region=private' }),
    'https://demo.test/REDACTED/v1/chat/completions?region=REDACTED',
  )
  assert.equal(detailAddress({ ...draft, provider: 'office' }), 'DSH · office')
  assert.equal(detailAddress({ ...draft, url: 'https://name:password@demo.test' }), '')
})

test('a batch detail represents the whole selected group, not the HTTP status of its first run', () => {
  const a = { ...row, outcome: success },
    b = { ...row, id: 'two', target: 'B', outcome: success }
  const last = { ...b, id: 'last', outcome: { ...success, http: 500, status: 'failed' as const } }
  const panel = resultPanel([a, b, last], true, 'two')
  assert.equal(panel.split, true)
  assert.deepEqual(panel.group, [b, last])
  assert.equal(panel.http, undefined)
  assert.equal(resultPanel([{ ...b, managed: true, probe: 'connect' }], false, '').http, undefined)
})

test('the batch denominator excludes cancelled, unstarted and running calls; only successes affect latency', () => {
  const run = { ...row, start: 1 }
  const s = batchSummary([
    { ...run, outcome: success },
    { ...run, outcome: { ...success, text: '', duration: 620 } },
    { ...run, outcome: { ...success, status: 'refused', duration: 700 } },
    { ...run, outcome: { ...success, status: 'timeout', duration: 2200 } },
    { ...run, outcome: { ...success, status: 'truncated', duration: 1100 } },
    { ...run, outcome: { ...success, status: 'cancelled', duration: 1600 } },
    { ...row, skipped: true },
    row,
    run,
  ])
  assert.equal(s.started, 7)
  assert.equal(s.skipped, 1)
  assert.equal(s.cancelled, 1)
  assert.equal(s.completed, 5)
  assert.equal(s.success, 2)
  assert.equal(s.matches, 1)
  assert.equal(s.failed, 1)
  assert.equal(s.truncated, 1)
  assert.equal(s.timeout, 1)
  assert.equal(s.mean, 490)
  assert.equal(s.p50, 360)
  assert.equal(s.p95, 620)
  assert.equal(s.successRate, '40.0%')
  assert.equal(s.matchRate, '20.0%')
})

test('do not invent rates for empty samples or apply the OK check to custom prompts', () => {
  const s = batchSummary([
    { ...row, skipped: true },
    { ...row, start: 1, outcome: { ...success, status: 'cancelled' } },
  ])
  assert.equal(s.successRate, '—')
  assert.equal(s.matchRate, '—')
  assert.equal(s.mean, undefined)
  assert.equal(batchSummary([{ ...row, expectOK: false, outcome: success }]).matchRate, undefined)
})

test('batch usage counts each reported field once, including zero and consumed tokens on failed calls', () => {
  const first = { input: 1933, output: 30, cached: 1024, cacheWrite: 0, reasoning: 9, total: 1963 }
  const s = batchSummary([
    { ...row, outcome: { ...success, usage: first } },
    { ...row, outcome: { ...success, status: 'failed', usage: { input: 10, output: 0, total: 10 } } },
    { ...row, outcome: { ...success, status: 'cancelled', usage: { total: 7 } } },
    { ...row, outcome: { ...success, status: 'timeout', usage: {} } },
    { ...row, start: 10 },
    { ...row, skipped: true },
  ])
  assert.deepEqual(s.usage, { input: 1943, output: 30, cached: 1024, cacheWrite: 0, reasoning: 9, total: 1980 })
  assert.deepEqual(s.coverage, {
    samples: 4,
    reported: { input: 2, output: 2, cached: 1, cacheWrite: 1, reasoning: 1, total: 3 },
  })
  assert.equal(s.tokens, 1980)
  const view = tokenUsage(s, zh)
  assert.equal(view.summary[0].partial, '仅 2/4 次')
  assert.equal(view.details.find((item) => item.key === 'total')?.partial, '仅 3/4 次')
  assert.equal(tokenUsage(s, en).details.find((item) => item.key === 'cached')?.partial, '1/4 runs')
  assert.equal(first.input, 1933)
})

test('batch totals do not join input from one run with output from another or turn missing data into zero', () => {
  const mixed = batchSummary([
    { ...row, outcome: { ...success, usage: { input: 1200 } } },
    { ...row, outcome: { ...success, usage: { output: 50 } } },
  ])
  assert.deepEqual(mixed.usage, { input: 1200, output: 50 })
  assert.equal(mixed.tokens, undefined)
  assert.deepEqual(batchSummary([row, { ...row, skipped: true }]).usage, {})
  assert.deepEqual(batchSummary([{ ...row, outcome: { ...success, usage: { total: 0 } } }]).usage, { total: 0 })
})

test('a per-target stop affects just its running and queued calls, never finished or skipped rows', () => {
  const rows = [
    { ...row, id: 'done', outcome: success },
    { ...row, id: 'live', start: 10 },
    { ...row, id: 'other', target: 'B', start: 10 },
    { ...row, id: 'queued' },
    { ...row, id: 'skipped', skipped: true },
  ]
  const groups = groupResults(rows, true)
  assert.deepEqual(
    pendingRows(groups[0]).map((r) => r.id),
    ['live', 'queued'],
  )
  assert.deepEqual(
    pendingRows(groups[1]).map((r) => r.id),
    ['other'],
  )
})

test('copy and display the raw response when present, otherwise assemble only response fields', () => {
  const outcome = {
    ...success,
    headers: { 'x-request-id': 'header-only' },
    request: { url: 'https://example.test', headers: {}, body: { prompt: 'request-only' } },
  }
  assert.deepEqual(JSON.parse(responseText(outcome)), success)
  assert.equal(responseText({ ...outcome, raw: '{ "n": 42 }' }), '{ "n": 42 }')
  assert.equal(responseText({ ...outcome, raw: '' }), '')
})
