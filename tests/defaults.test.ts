import { test } from 'node:test'
import assert from 'node:assert/strict'

test('a fresh quick call is ready without a prompt or key', async () => {
  const mod = await import('../src/shared/defaults.ts').catch(() => null)
  assert.ok(mod, 'quick-call defaults are unavailable')
  const d = mod.defaults()
  assert.equal(d.user, '请只回复 OK')
  assert.equal(d.params.temperature, 0)
  assert.equal(d.params.stream, true)
  assert.equal(d.timeout, 120)
  assert.equal(d.key, '')
  assert.equal(mod.defaults(true).user, 'Reply with OK only.')
  d.params.temperature = 1
  assert.equal(mod.defaults().params.temperature, 0)
})

test('image changes preserve a custom prompt and restore only the built-in template', async () => {
  const { imagePrompt } = await import('../src/shared/defaults.ts')
  assert.equal(imagePrompt('自写', 0, 2, false), '自写')
  assert.equal(imagePrompt('请只回复 OK', 0, 1, false), '请用一句话描述这张图片。')
  assert.equal(imagePrompt('请用一句话描述这张图片。', 1, 0, false), '请只回复 OK')
  assert.equal(imagePrompt('', 1, 0, false), '')
})
