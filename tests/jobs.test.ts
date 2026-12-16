import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'

test('a stopped queue dispatches no more runs', async () => {
  const { schedule } = await import('../src/shared/jobs.ts')
  const ctrl = new AbortController()
  const started: number[] = []
  await schedule([1, 2, 3], 1, 0, ctrl.signal, async (i) => {
    started.push(i)
    ctrl.abort()
  })
  assert.deepEqual(started, [1])
})

test('batch statistics separate cancellations, refused replies, OK and missing samples', async () => {
  const { stats } = await import('../src/shared/jobs.ts')
  const row = { text: 'OK', reasoning: '', duration: 5, status: 'success' as const, usage: { total: 12 } }
  const s = stats([
    row,
    { ...row, duration: 45, text: 'Hi' },
    { ...row, status: 'cancelled' },
    { ...row, status: 'timeout' },
  ])
  assert.equal(s.mean, 25)
  assert.equal(s.p95, 45)
  assert.equal(s.completed, 3)
  assert.equal(s.success, 2)
  assert.equal(s.matches, 1)
  assert.equal(stats([]).mean, undefined)
})

test('results stay associated with their run and headers are redacted from copies', async () => {
  const { appendPiece, redact, curl, updateRun } = await import('../src/shared/jobs.ts')
  const r = { id: 'new', text: 'yes', reasoning: '', events: '' }
  assert.deepEqual(updateRun([r], 'previous', { text: 'wrong' }), [r])
  assert.equal(appendPiece(r, { type: 'text', value: '!', replace: false }).text, 'yes!')
  assert.equal(appendPiece(r, { type: 'text', value: 'abc', replace: true }).text, 'abc')
  const request = {
    url: 'https://api.example/test?token=not-for-copy',
    headers: { 'X-Foo': 'not-for-copy', Authorization: 'Bearer not-for-copy' },
    body: { input: "I'm testing", apiKey: 'not-for-copy' },
  }
  assert.doesNotMatch(JSON.stringify(redact(request)), /not-for-copy/)
  assert.doesNotMatch(curl(request), /not-for-copy/)
  assert.match(curl(request), /testing/)
})

test('selecting a new saved target retains input and never inherits a transient key', async () => {
  const { savedDraft } = await import('../src/shared/jobs.ts')
  const d = { ...defaults(), user: '自写', key: 'temporary', url: 'https://different.example' }
  const lib = {
    revision: 1,
    connections: [
      {
        id: 'c',
        name: 'another',
        url: 'https://another.example',
        protocol: 'chat' as const,
        timeout: 120,
        headers: {},
        hasKey: true,
      },
    ],
    templates: [],
    models: [{ id: 'm', name: 'model', model: 'new', params: { stream: true }, connectionId: 'c' }],
  }
  const changed = savedDraft(d, lib, 'm')
  assert.equal(changed.key, '')
  assert.equal(changed.user, '自写')
  assert.equal(changed.url, 'https://another.example')
  assert.equal(changed.stored, true)
  assert.throws(() => savedDraft(d, lib, 'missing'))
})

test('preview hides a custom credential even if it also appears in a nested field', async () => {
  const { redact } = await import('../src/shared/jobs.ts')
  const r = redact({
    url: 'https://example.test',
    headers: { 'X-Api-Key': 'test-credential-123' },
    body: {
      other: 'test-credential-123',
      metadata: { 'x-auth-token': 'do-not-copy' },
      max_tokens: 38,
    },
  })
  assert.doesNotMatch(JSON.stringify(r), /test-credential-123|do-not-copy/)
  assert.equal(r.body.max_tokens, 38)
})
