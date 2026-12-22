import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Template } from '../src/shared/types.ts'
import { defaults } from '../src/shared/defaults.ts'
import { applyTemplate, editPromptForm, promptForm } from '../src/client/prompts.ts'
import { menuFocus, menuKey, menuPlacement } from '../src/client/menu.ts'
import { templateSections } from '../src/client/templateOptions.ts'

const text: Template = {
  id: 'tpl-text',
  name: '全诊病历',
  userMode: 'text',
  systemMode: 'json',
  user: 'report',
  system: '{"lang":"zh"}',
}
const json: Template = {
  ...text,
  id: 'tpl-json',
  userMode: 'json',
  systemMode: 'text',
  user: '{"report":1}',
  system: 'rules',
}

test('the text menu groups built-ins before personal templates without a placeholder or commands', () => {
  const groups = templateSections([text, json], 'text', false)
  assert.deepEqual(
    groups.map((g) => g.kind),
    ['builtins', 'personal'],
  )
  assert.deepEqual(
    groups[0].items.map((p) => p.id),
    ['builtin-ok', 'builtin-zh', 'builtin-json', 'builtin-math', 'builtin-image'],
  )
  assert.deepEqual(groups[1].items, [text])
})

test('absent and wrong-mode personal templates do not create empty headings in either language', () => {
  for (const en of [true, false]) {
    for (const items of [[], [text]]) {
      const groups = templateSections(items, 'json', en)
      assert.deepEqual(
        groups.map((g) => g.kind),
        ['builtins'],
      )
      assert.equal(groups[0].items.length, 4)
      for (const tpl of groups[0].items) assert.doesNotThrow(() => JSON.parse(tpl.user))
    }
    assert.equal(templateSections([json], 'text', en).length, 1)
  }
})

test('same names and command-like names select the right saved object and preserve the other drafts', () => {
  const other = { ...json, id: 'tpl-second', user: '{"report":2}' }
  const named = { ...json, id: 'tpl-manage', name: '管理模板…' }
  const personal = templateSections([text, json, other, named], 'json', false).find(
    (g) => g.kind === 'personal',
  )
  assert.deepEqual(personal?.items, [json, other, named])
  const active = editPromptForm(
    promptForm(defaults()),
    { user: 'parked', systemMode: 'json', system: '{"before":true}' },
    false,
  )
  const applied = applyTemplate(active, personal!.items[1], false)
  assert.equal(applied.draft.user, '{"report":2}')
  assert.equal(applied.draft.system, 'rules')
  const restored = editPromptForm(applied, { userMode: 'text', systemMode: 'json' }, false)
  assert.equal(restored.draft.user, 'parked')
  assert.equal(restored.draft.system, '{"before":true}')
})

const key = (value: string) => ({
  key: value,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  isComposing: false,
})
test('arrows move across both groups to the two footer actions and wrap without landing on labels', () => {
  // Five built-ins, one personal template, Save, Manage.
  assert.equal(menuKey(key('ArrowDown'), 4, 8), 5)
  assert.equal(menuKey(key('ArrowDown'), 5, 8), 6)
  assert.equal(menuKey(key('ArrowDown'), 7, 8), 0)
  assert.equal(menuKey(key('ArrowUp'), 0, 8), 7)
  assert.equal(menuKey(key('Home'), 3, 8), 0)
  assert.equal(menuKey(key('End'), 3, 8), 7)
})

test('Escape returns to the trigger, Tab leaves, and send shortcuts cannot pick a template', () => {
  assert.equal(menuKey(key('Escape'), 2, 7), 'close')
  assert.equal(menuKey(key('Tab'), 2, 7), 'leave')
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { repeat: true }, { isComposing: true }])
    assert.equal(menuKey({ ...key('Enter'), ...extra }, 2, 7), 'block')
  assert.equal(menuKey(key('Enter'), 2, 7), undefined)
  assert.equal(menuKey(key(' '), 2, 7), undefined)
})

test('a normal menu opens below the trigger; a bottom right menu flips up and stays in view', () => {
  const viewport = { width: 960, height: 680 },
    size = { width: 220, height: 330 }
  const below = menuPlacement({ left: 352, right: 402, top: 160, bottom: 188 }, viewport, size)
  assert.ok(below && below.left === 352 && below.top > 188 && below.top + 330 <= 680)
  const above = menuPlacement({ left: 880, right: 942, top: 580, bottom: 608 }, viewport, size)
  assert.ok(above && above.left + 220 <= 952 && above.top >= 8 && above.top + 330 < 580)
})

test('a long menu is bounded on narrow and short screens; an offscreen trigger dismisses it', () => {
  const viewport = { width: 160, height: 280 },
    size = { width: 240, height: 780 }
  const place = menuPlacement({ left: 5, right: 61, top: 88, bottom: 116 }, viewport, size)
  assert.ok(place && place.left >= 8 && place.left + place.width <= 152 && place.width > 0)
  assert.ok(place.top >= 8 && place.top + place.maxHeight <= 272 && place.maxHeight >= 120)
  assert.equal(menuPlacement({ left: 24, right: 81, top: -88, bottom: -60 }, viewport, size), undefined)
})

test('loading personal templates preserves a focused example or command even when its position changes', () => {
  const builtins = ['builtin-ok', 'builtin-zh']
  const commands = ['save', 'manage']
  const before = [...builtins, ...commands]
  const after = [...builtins, 'tpl-1', 'tpl-2', ...commands]
  assert.equal(menuFocus(before, null, false), 'builtin-ok')
  assert.equal(menuFocus(before, null, true), 'manage')
  assert.equal(menuFocus(after, before[1], false), 'builtin-zh')
  assert.equal(menuFocus(after, before[3], false), 'manage')
})

test('a short window keeps the actions visible whenever the footer and first labelled row fit', () => {
  const anchor = { left: 255, right: 312, top: 162, bottom: 190 }
  const viewport = { width: 400, height: 352 }
  const size = { width: 200, height: 400 }
  const place = menuPlacement(anchor, viewport, size, 66)
  assert.equal(place?.maxHeight, 149)
  assert.equal(place?.scrollAll, false)
  // A wrapped footer on a very narrow device leaves too little room for a labelled option.
  assert.equal(menuPlacement(anchor, viewport, size, 108)?.scrollAll, true)
})
