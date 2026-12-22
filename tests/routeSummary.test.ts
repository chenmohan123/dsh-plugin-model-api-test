import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import type { Draft, Library } from '../src/shared/types.ts'
import { modelGroups } from '../src/client/consoleState.ts'
import { resolveTarget } from '../src/client/state.ts'
import { insecureHttp, routeSummary, presetSelected, presets, urlPatch } from '../src/client/routeSummary.ts'

const direct: Draft = { ...defaults(), url: 'https://api.test', model: 'demo' }

test('the route strip shows the actual operation without requiring a complete prompt', () => {
  for (const [protocol, path] of [
    ['chat', '/v1/chat/completions'],
    ['responses', '/v1/responses'],
    ['messages', '/v1/messages'],
    ['dashscope', '/api/v1/services/aigc/text-generation/generation'],
  ] as const) {
    assert.deepEqual(routeSummary({ ...direct, protocol, user: '' }), {
      method: 'POST',
      address: `https://api.test${path}`,
    })
  }
  const url = 'https://api.test/proxy/v1/chat/completions'
  assert.equal(routeSummary({ ...direct, url })?.address, url)
  assert.equal(
    routeSummary({ ...direct, exact: true, url: 'https://api.test/custom' })?.address,
    'https://api.test/custom',
  )
})

test('DashScope follows the active image input, including a hand-edited raw request instead of the form', () => {
  const d: Draft = { ...direct, protocol: 'dashscope' }
  const data = 'data:image/png;base64,iVBORw0KGgo='
  const images = [{ name: 'image.png', data, size: 8 }]
  const raw = (content: unknown) =>
    JSON.stringify({ model: 'demo', input: { messages: [{ role: 'user', content }] } })
  const multi = 'https://api.test/api/v1/services/aigc/multimodal-generation/generation'
  assert.equal(routeSummary({ ...d, images })?.address, multi)
  assert.equal(routeSummary({ ...d, visionHint: true })?.address, multi)
  assert.equal(routeSummary({ ...d, raw: raw([{ image: data }]) })?.address, multi)
  assert.equal(
    routeSummary({ ...d, images, raw: raw('text only') })?.address,
    'https://api.test/api/v1/services/aigc/text-generation/generation',
  )
  assert.equal(routeSummary({ ...d, images, dashMode: 'text' }), undefined)
  assert.equal(routeSummary({ ...d, raw: '{' }), undefined)
})

test('the route and its tooltip never echo path credentials, header values or query values', () => {
  const d = {
    ...direct,
    key: 'secret/key',
    headers: { Authorization: 'Bearer header-value' },
    url: 'https://api.test/secret%2Fkey/header-value/v1?region=east&api-version=private',
  }
  assert.deepEqual(routeSummary(d), {
    method: 'POST',
    address: 'https://api.test/REDACTED/REDACTED/v1/chat/completions?region=REDACTED&api-version=REDACTED',
  })
  assert.equal(d.key, 'secret/key')
  assert.equal(d.headers.Authorization, 'Bearer header-value')
})

test('invalid, unsafe and mismatched addresses never fall back to the pasted URL', () => {
  for (const url of [
    '',
    'https://',
    'https://user:pass@api.test',
    'https://sk-privatekey123.example/v1',
    'https://api.test?api_key=private',
    'https://api.test/v1/messages',
  ])
    assert.equal(routeSummary({ ...direct, url }), undefined)
})

test('managed targets display only the sanitized model ID, never a fabricated HTTP call', () => {
  const managed = { ...direct, provider: 'office', url: 'https://private.test' }
  assert.deepEqual(routeSummary(managed), { method: 'DSH', address: 'demo' })
  assert.deepEqual(routeSummary({ ...managed, model: 'Bearer private' }), { method: 'DSH', address: '•••' })
})

test('the HTTP warning distinguishes local loopback from similarly named remote hosts', () => {
  for (const url of [
    'http://localhost:11434/v1',
    'http://127.0.0.1',
    'http://[::1]:8000',
    'https://api.test',
  ]) {
    assert.equal(insecureHttp(url), false)
  }
  for (const url of ['http://localhost.test', 'HTTP://api.test', 'http://127.0.0.1.test']) {
    assert.equal(insecureHttp(url), true)
  }
})

test('a remounted provider preset keeps its protocol when a conflicting complete endpoint is pasted', () => {
  const url = 'https://api.test/v1/messages'
  const chosen = { ...defaults(), ...presets.responses }
  assert.equal(presetSelected(chosen), true)
  assert.equal(presetSelected({ ...chosen, connectionId: 'saved' }), false)
  assert.equal(presetSelected(defaults()), false)
  assert.equal({ ...chosen, ...urlPatch(chosen, url, presetSelected(chosen)) }.protocol, 'responses')
  assert.equal({ ...direct, ...urlPatch(direct, url, true) }.protocol, 'chat')
  assert.deepEqual(urlPatch(direct, `  ${url}  `, false), { url, protocol: 'messages' })
  assert.equal(urlPatch(chosen, 'https://other.test/v1', false).protocol, 'responses')
})

test('the shared library switches between same-connection aliases without changing the request address', () => {
  const model = { name: 'Demo', model: 'version1', connectionId: 'c', params: { stream: true } }
  const lib: Library = {
    revision: 1,
    templates: [],
    connections: [
      { id: 'c', name: 'Shared', protocol: 'chat', url: direct.url, timeout: 120, headers: {}, hasKey: false },
    ],
    models: [
      { ...model, id: 'm1' },
      { ...model, id: 'm2', model: 'version2' },
      { ...model, id: 'other', connectionId: 'other' },
      { ...model, id: 'managed', connectionId: undefined, provider: 'office' },
    ],
  }
  const options = modelGroups(lib, [], (z) => z).find((group) => group.id === 'connection:c')!.items
  assert.deepEqual(
    options.map((m) => m.name),
    ['Demo · version1', 'Demo · version2'],
  )
  for (const [i, option] of options.entries()) {
    const target = resolveTarget(option.id, direct, lib, [])
    assert.equal(target.model, `version${i + 1}`)
    assert.deepEqual(routeSummary(target), { method: 'POST', address: 'https://api.test/v1/chat/completions' })
  }
})
