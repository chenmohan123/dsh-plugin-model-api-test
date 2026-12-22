import assert from 'node:assert/strict'
import { test } from 'node:test'
import { builtins, defaults } from '../src/shared/defaults.ts'
import type { Draft, Library, Template, Translate } from '../src/shared/types.ts'
import { buildRequest } from '../src/protocols/request.ts'
import {
  configDraft,
  managed,
  promptOnly,
  refreshDraft,
  resolveTarget,
  validatePrompt,
} from '../src/client/state.ts'
import { editorIssue, manualDraft, startingDraft } from '../src/client/consoleState.ts'
import { photoPatch } from '../src/editor/photos.ts'
import {
  promptForm,
  editPromptForm,
  templateGroups,
  applyTemplate,
  templateDraft,
  expectsOK,
} from '../src/client/prompts.ts'
import { promptIssue, scheduleSyntax } from '../src/editor/json.ts'

const zh: Translate = (z) => z
const en: Translate = (_, e) => e
const draft: Draft = { ...defaults(), model: 'demo', url: 'https://example.test', key: 'test-key' }
const lib: Library = {
  revision: 1,
  connections: [
    {
      id: 'one',
      name: 'test',
      protocol: 'chat',
      url: 'https://example.test',
      headers: {},
      timeout: 120,
      hasKey: false,
    },
  ],
  models: [{ id: 'a', connectionId: 'one', name: 'test', model: 'other', params: { stream: true } }],
  templates: [],
}
const initial = () => promptForm(draft)
const update = (form: ReturnType<typeof promptForm>, patch: Partial<Draft>) =>
  editPromptForm(form, patch, false)

test('switching a normal prompt opens a valid independent JSON example and returns the exact text', () => {
  const text = update(initial(), { user: '  请按原文答复\n' })
  const json = update(text, { userMode: 'json' })
  assert.equal(json.draft.user, '{\n  "instruction": "请只回复 OK"\n}')
  assert.equal(promptIssue(json.draft, zh), undefined)
  assert.equal(update(json, { userMode: 'text' }).draft.user, '  请按原文答复\n')
  const english = editPromptForm(promptForm(defaults(true)), { userMode: 'json' }, true)
  assert.deepEqual(JSON.parse(english.draft.user), { instruction: 'Reply with OK only.' })
})

test('four prompt slots preserve empty edits, invalid JSON, whitespace and large integer lexemes independently', () => {
  const source = ' {"id": 9223372036854775807} \n'
  let f = update(initial(), { user: '', system: 'be precise' })
  f = update(f, { systemMode: 'json' })
  assert.equal(f.draft.system, '{}')
  assert.equal(f.draft.user, '')
  f = update(f, { system: source, userMode: 'json' })
  f = update(f, { user: '{"unfinished":' })
  f = update(f, { systemMode: 'text', userMode: 'text' })
  assert.deepEqual(promptOnly(f.draft), {
    user: '',
    system: 'be precise',
    userMode: 'text',
    systemMode: 'text',
  })
  f = update(f, { user: 'text 2', systemMode: 'json' })
  assert.equal(f.draft.system, source)
  f = update(f, { userMode: 'json' })
  assert.equal(f.draft.user, '{"unfinished":')
  assert.equal(f.draft.system, source)
  f = update(f, { user: '', system: '' })
  f = update(update(f, { systemMode: 'text', userMode: 'text' }), { systemMode: 'json', userMode: 'json' })
  assert.equal(f.draft.user, '')
  assert.equal(f.draft.system, '')
})

test('invalid parked drafts never reach sent or saved data and survive target changes, raw and reset boundaries', () => {
  let f = update(initial(), {
    userMode: 'json',
    systemMode: 'json',
    user: '{secret-user',
    system: '{secret-system',
  })
  f = update(f, { userMode: 'text', systemMode: 'text' })
  assert.doesNotThrow(() => validatePrompt(f.draft))
  assert.doesNotMatch(JSON.stringify(f.draft), /secret-/)
  for (const target of [
    manualDraft(f.draft),
    managed(f.draft, { id: 'x', provider: 'host' }),
    resolveTarget('a', f.draft, lib, []),
  ]) {
    assert.doesNotMatch(JSON.stringify(target), /secret-/)
    f = { ...f, draft: target }
  }
  assert.doesNotMatch(JSON.stringify(configDraft(f.draft, false)), /secret-/)
  const body = buildRequest(f.draft).body
  assert.deepEqual(body.messages, [{ role: 'user', content: '请只回复 OK' }])
  f = update(update(f, { raw: JSON.stringify(body) }), { raw: undefined })
  assert.equal(update(f, { userMode: 'json' }).draft.user, '{secret-user')
  assert.equal(update(f, { systemMode: 'json' }).draft.system, '{secret-system')
  assert.doesNotMatch(update(promptForm(defaults()), { userMode: 'json' }).draft.user, /secret-/)
})

test('JSON input is sent as the original string and never becomes the request or the response schema', () => {
  const input = ' {"model":"not-the-model","id":9007199254740993}\n'
  const f = update(initial(), { userMode: 'json', user: input, systemMode: 'json', system: '{"tone":"brief"}' })
  const { body } = buildRequest(f.draft)
  assert.equal(body.model, 'demo')
  assert.equal(body.response_format, undefined)
  assert.deepEqual(body.messages, [
    { role: 'system', content: '{"tone":"brief"}' },
    { role: 'user', content: input },
  ])
  assert.equal(update(f, { userMode: 'text' }).draft.user, '请只回复 OK')
})

test('attachment changes never replace JSON or user-authored text, and untouched image prompts remain automatic', () => {
  const photos = [{ name: 'a', size: 1, data: 'test' }]
  let f = update(initial(), { userMode: 'json' })
  const content = f.draft.user
  f = update(f, photoPatch(f.draft, photos, false, f.protectText))
  assert.equal(f.draft.user, content)
  f = update(f, { userMode: 'text' })
  assert.equal(f.draft.user, '请用一句话描述这张图片。')
  assert.equal(f.draft.images, photos)
  f = update(f, { user: 'custom' })
  f = update(f, { userMode: 'json' })
  f = update(f, photoPatch(f.draft, [], false, f.protectText))
  f = update(f, { userMode: 'text' })
  assert.equal(f.draft.user, 'custom')
  assert.equal(f.protectText, true)
  assert.equal(update(f, { userMode: 'json' }).draft.user, content)
})

test('submission checks active JSON immediately with field and location but without private source snippets', () => {
  const f = update(initial(), { userMode: 'json', user: '{\n "q": private-value}' })
  const issue = promptIssue(f.draft, zh)
  assert.equal(issue?.field, 'user')
  assert.match(issue!.message, /用户提示词.*第 2 行/)
  assert.throws(
    () => validatePrompt(f.draft),
    (e) => e instanceof Error && !e.message.includes('private-value') && /JSON/.test(e.message),
  )
  const text = update(f, { userMode: 'text' })
  assert.equal(promptIssue(text.draft, zh), undefined)
  const sys = update(text, { systemMode: 'json', system: '{' })
  assert.equal(promptIssue(sys.draft, en)?.field, 'system')
  assert.match(promptIssue(sys.draft, en)!.message, /System prompt.*line 1/)
  assert.throws(() => validatePrompt({ ...sys.draft, provider: 'host' }), /JSON/)
  assert.doesNotThrow(() => validatePrompt({ ...sys.draft, raw: '{}' }))
  assert.equal(promptIssue({ ...sys.draft, system: '' }, zh), undefined)
})

test('JSON syntax feedback waits 500 ms after the last edit and can be cancelled on a mode switch', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const reports: string[] = []
  const show = (message: string) => reports.push(message)
  const cancel = scheduleSyntax('{', zh, show)
  t.mock.timers.tick(490)
  assert.deepEqual(reports, [])
  cancel()
  scheduleSyntax('{"a":}', zh, show)
  t.mock.timers.tick(499)
  assert.deepEqual(reports, [])
  t.mock.timers.tick(1)
  assert.equal(reports.length, 1)
  assert.match(reports[0], /第 1 行/)
  const leave = scheduleSyntax('[', zh, show)
  leave()
  t.mock.timers.tick(1000)
  assert.equal(reports.length, 1)
})

const mixed: Template = {
  id: 'tpl-mixed',
  name: 'report',
  userMode: 'json',
  user: '{"q":42}',
  systemMode: 'text',
  system: 'Be brief',
}

test('built-in input examples use valid JSON in both locales, while the old JSON output test stays text', () => {
  for (const english of [false, true]) {
    const groups = templateGroups([], english)
    const original = groups.text.find((p) => p.id === 'builtin-json')
    assert.ok(original)
    assert.match(original.name, english ? /output/i : /输出/)
    assert.equal(groups.json.length, 4)
    assert.equal(new Set(groups.all.map((p) => p.id)).size, groups.all.length)
    for (const tpl of groups.json) {
      assert.equal(tpl.userMode, 'json')
      const request = buildRequest({ ...draft, ...promptOnly(tpl) })
      assert.equal(request.body.messages[0].content, tpl.user)
      assert.ok(JSON.parse(tpl.user).instruction || JSON.parse(tpl.user).task)
    }
    assert.deepEqual(
      groups.json.map((p) => p.id),
      builtins(!english)
        .filter((p) => p.userMode === 'json')
        .map((p) => p.id),
    )
    const old = startingDraft({ ...lib, defaultTemplate: 'builtin-json' }, english)
    assert.equal(old.userMode, 'text')
    assert.equal(old.user, original.user)
    const current = startingDraft({ ...lib, defaultTemplate: groups.json[0].id }, english)
    assert.equal(current.userMode, 'json')
    assert.ok(expectsOK(current, english))
    assert.equal(expectsOK({ ...current, system: 'extra rule' }, english), false)
    assert.equal(expectsOK({ ...current, user: groups.json[1].user }, english), false)
  }
})

test('one library groups mixed templates by user input mode and keeps same-name templates separate', () => {
  const text: Template = {
    ...mixed,
    id: 'tpl-text',
    userMode: 'text',
    user: 'text',
    systemMode: 'json',
    system: '{}',
  }
  const groups = templateGroups([text, mixed], false)
  assert.equal(groups.all.length, groups.json.length + groups.text.length)
  assert.deepEqual(
    groups.text.filter((t) => t.name === 'report'),
    [text],
  )
  assert.deepEqual(
    groups.json.filter((t) => t.name === 'report'),
    [mixed],
  )
  assert.deepEqual(
    groups.all.filter((t) => t.name === 'report'),
    [text, mixed],
  )
})

test('built-ins update only the user prompt; a personal template restores its system mode and leaves opposite drafts intact', () => {
  const images = [{ name: 'a', data: 'photo', size: 10 }]
  let f = update(initial(), { user: 'keep text', system: 'first rules', images })
  f = update(f, { systemMode: 'json', system: '{"role":"test"}' })
  const json = templateGroups([], false).json[0]
  assert.ok(json)
  f = applyTemplate(f, json, false)
  assert.equal(f.draft.systemMode, 'json')
  assert.equal(f.draft.system, '{"role":"test"}')
  assert.equal(f.draft.userMode, 'json')
  assert.equal(f.draft.images, images)
  assert.equal(f.draft.params, draft.params)
  assert.equal(f.draft.key, 'test-key')
  f = applyTemplate(f, mixed, false)
  assert.deepEqual(promptOnly(f.draft), promptOnly(mixed))
  f = update(f, { userMode: 'text', systemMode: 'json' })
  assert.equal(f.draft.user, 'keep text')
  assert.equal(f.draft.system, '{"role":"test"}')
  const custom = applyTemplate(f, { ...mixed, user: '请只回复 OK', userMode: 'text' }, false)
  assert.equal(custom.protectText, true)
})

test('save as template takes only the active user and system slots; the original draft and secrets stay local', () => {
  let f = update(initial(), {
    user: 'private text',
    system: 'private system',
    images: [{ name: 'a', size: 1, data: 'private image' }],
  })
  f = update(f, { userMode: 'json', systemMode: 'json', user: '{"a":1}', system: '{"language":"zh"}' })
  assert.deepEqual(templateDraft(f.draft), {
    id: '',
    name: '',
    userMode: 'json',
    user: '{"a":1}',
    systemMode: 'json',
    system: '{"language":"zh"}',
  })
  const raw = { ...draft, raw: '{"model":"demo"}' }
  assert.equal(expectsOK(raw, false), false)
})

test('saving a model never depends on prompt debounce but still checks parameters and pending uploads', () => {
  const errors = { user: 'incomplete user JSON', system: 'incomplete system JSON' }
  assert.equal(editorIssue({}, true, 'model'), undefined)
  assert.equal(editorIssue(errors, true, 'model'), undefined)
  assert.deepEqual(editorIssue(errors, true), ['user', 'incomplete user JSON'])
  assert.deepEqual(editorIssue({ ...errors, parameterIssue: 'invalid limit' }, true, 'model'), [
    'parameterIssue',
    'invalid limit',
  ])
  assert.deepEqual(editorIssue({ ...errors, images: 'reading' }, true, 'model'), ['images', 'reading'])
})

test('saving a template preserves local endpoint and parameter edits unless the backing connection changed', () => {
  const versioned = {
    ...lib,
    connections: lib.connections.map((c) => ({ ...c, recordVersion: 'c1' })),
    models: lib.models.map((m) => ({ ...m, recordVersion: 'm1' })),
  }
  let f = promptForm(resolveTarget('a', draft, versioned, []))
  f = update(f, { user: 'park this', params: { stream: false, maxTokens: 88 } })
  f = update(f, { userMode: 'json', url: 'https://edited.example/v1' })
  const saved = { ...versioned, templates: [mixed], revision: 2 }
  const next = refreshDraft(f.draft, saved, false)
  assert.equal(next.url, 'https://edited.example/v1')
  assert.equal(next.params.maxTokens, 88)
  assert.equal(next.stored, false)
  assert.equal(next.revision, 2)
  assert.equal(update({ ...f, draft: next }, { userMode: 'text' }).draft.user, 'park this')
  const changed = refreshDraft(
    next,
    { ...saved, connections: saved.connections.map((c) => ({ ...c, recordVersion: 'c2' })) },
    false,
  )
  assert.equal(changed.connectionId, undefined)
  assert.equal(changed.key, '')
  assert.equal(changed.userMode, 'json')
  assert.equal(changed.user, next.user)
})
