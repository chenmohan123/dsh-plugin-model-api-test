import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/shared/defaults.ts'
import type { Draft, Translate } from '../src/shared/types.ts'
import { modelActionHint, presetDraft, presetSelected, type PresetId } from '../src/client/routeSummary.ts'
import { menuFocus, menuKey, menuPlacement } from '../src/client/menu.ts'

const zh: Translate = (z) => z
const en: Translate = (_, english) => english
const ready = { ...defaults(), model: 'test', url: 'https://example.test/v1' }

test('direct actions give one specific hint for each missing combination, including whitespace', () => {
  assert.equal(modelActionHint(defaults(), false, zh), '请先填写接口地址和模型 ID')
  assert.equal(modelActionHint({ ...ready, model: '  ' }, false, zh), '请先填写模型 ID')
  assert.equal(modelActionHint({ ...ready, url: '  ' }, false, zh), '请先填写接口地址')
  assert.match(modelActionHint(defaults(), false, en), /endpoint.*model ID/i)
  assert.match(modelActionHint({ ...ready, url: '' }, false, en), /endpoint/i)
})

test('DSH needs only a model; neither route requires a key or a prompt to open the actions', () => {
  for (const t of [zh, en]) {
    const direct = { ...ready, key: '', user: '' }
    const managed = { ...direct, provider: 'office', url: '' }
    assert.equal(modelActionHint(direct, false, t), '')
    assert.equal(modelActionHint(managed, false, t), '')
    assert.match(modelActionHint({ ...managed, model: ' ' }, false, t), /ID/)
    assert.doesNotMatch(modelActionHint({ ...managed, model: ' ' }, false, t), /地址|endpoint/i)
  }
})

test('query progress is distinct from missing fields and clears when the query finishes', () => {
  for (const draft of [ready, defaults(), { ...ready, provider: 'managed', url: '' }]) {
    assert.equal(modelActionHint(draft, true, zh), '正在获取模型信息…')
    assert.match(modelActionHint(draft, true, en), /fetching/i)
    assert.notEqual(modelActionHint(draft, true, zh), modelActionHint(draft, false, zh))
  }
})

test('all six presets keep prompts and images but never carry bindings, private headers or API keys', () => {
  const original: Draft = {
    ...ready,
    key: 'fixture-key',
    stored: true,
    connectionId: 'c',
    modelId: 'm',
    headers: { Authorization: 'private' },
    raw: '{}',
    params: { stream: false, temperature: 0.4 },
    user: '{"q":1}',
    userMode: 'json',
    system: 'rule',
    images: [{ name: 'photo', size: 1, data: 'sample' }],
  }
  const expected: [PresetId, string, string][] = [
    ['openai', 'chat', 'https://api.openai.com/v1'],
    ['responses', 'responses', 'https://api.openai.com/v1'],
    ['anthropic', 'messages', 'https://api.anthropic.com'],
    ['dashscope', 'dashscope', 'https://dashscope.aliyuncs.com/api/v1'],
    ['bailian', 'chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
    ['local', 'chat', 'http://localhost:11434/v1'],
  ]
  for (const [id, protocol, url] of expected) {
    const next = presetDraft(original, id)
    assert.equal(next.protocol, protocol)
    assert.equal(next.url, url)
    assert.equal(presetSelected(next), true)
    assert.equal(next.user, original.user)
    assert.equal(next.userMode, 'json')
    assert.equal(next.system, 'rule')
    assert.equal(next.images, original.images)
    assert.equal(next.model, '')
    assert.equal(next.raw, undefined)
    assert.equal(next.key, '')
    assert.deepEqual(next.headers, {})
    assert.ok(!next.connectionId && !next.modelId && !next.stored)
    assert.equal(modelActionHint(next, false, zh), '请先填写模型 ID')
  }
})

test('the right-hand menu aligns with its button and leaves a 16px window margin and a 6px gap', () => {
  const rect = { left: 724, right: 754, top: 76, bottom: 106 }
  const viewport = { width: 763, height: 317 }
  const menu = menuPlacement(rect, viewport, { width: 136, height: 166 }, 0, 'end')
  assert.ok(menu)
  assert.equal(menu.width, 200)
  assert.equal(menu.left + menu.width, 747)
  assert.equal(menu.top, 112)
  const preset = menuPlacement(
    { ...rect, left: 605, right: 690 },
    viewport,
    { width: 235, height: 210 },
    0,
    'end',
  )
  assert.ok(preset)
  assert.equal(preset.left + preset.width, 690)
  assert.ok(preset.top + preset.maxHeight <= viewport.height - 8)
})

test('right-hand menus shrink and flip instead of running off narrow windows or the edge of a docked pane', () => {
  const size = { width: 380, height: 212 }
  for (const width of [188, 241, 763]) {
    const place = menuPlacement(
      { left: width - 42, right: width - 12, top: 238, bottom: 268 },
      { width, height: 300 },
      size,
      0,
      'end',
    )
    assert.ok(place)
    assert.equal(place.width, Math.min(width - 32, 240))
    assert.ok(place.left >= 16 && place.left + place.width <= width - 16)
    assert.equal(place.top + place.maxHeight, 232)
  }
  const docked = menuPlacement(
    { left: 696, right: 726, top: 40, bottom: 70 },
    { width: 1120, height: 600, left: 415, right: 736 },
    size,
    0,
    'end',
  )
  assert.ok(docked && docked.left + docked.width === 720)
})

test('when all actions are disabled native scrolling still works without activating a command', () => {
  const action = (key: string) =>
    menuKey({ key, ctrlKey: false, metaKey: false, repeat: false, isComposing: false }, -1, 0)
  for (const k of ['Home', 'End', 'ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'])
    assert.equal(action(k), undefined)
  assert.equal(action('Enter'), 'block')
  assert.equal(action('Escape'), 'close')
  assert.equal(action('Tab'), 'leave')
})

test('a short window shows the missing-fields hint before the two disabled commands', () => {
  const place = menuPlacement(
    { left: 714, right: 744, top: 96, bottom: 126 },
    { width: 760, height: 220 },
    { width: 210, height: 113 },
    0,
    'end',
  )
  assert.equal(place?.maxHeight, 82)
  assert.equal(place?.clipped, true)
  const normal = menuPlacement(
    { left: 714, right: 744, top: 96, bottom: 126 },
    { width: 760, height: 500 },
    { width: 210, height: 113 },
    0,
    'end',
  )
  assert.equal(normal?.clipped, false)
})

test('opening a clipped shared menu does not auto-scroll past the hint to the first enabled action', () => {
  const place = menuPlacement(
    { left: 354, right: 384, top: 162, bottom: 190 },
    { width: 400, height: 352 },
    { width: 220, height: 190 },
    0,
    'end',
  )
  assert.equal(place?.maxHeight, 148)
  const actions = ['add', 'temporary']
  assert.equal(menuFocus(actions, null, false, true), undefined)
  assert.equal(menuFocus(actions, 'temporary', false, true), 'temporary')
  assert.equal(menuFocus(actions, null, false, false), 'add')
  const key = { key: 'ArrowDown', ctrlKey: false, metaKey: false, repeat: false, isComposing: false }
  assert.equal(menuKey(key, -1, actions.length), 0)
  assert.equal(menuKey({ ...key, key: 'ArrowUp' }, -1, actions.length), 1)
})
