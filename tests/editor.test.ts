import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults } from '../src/shared/defaults.ts'
import type { Photo } from '../src/shared/types.ts'

const input = import('../src/editor/input.ts').catch(loadFailure)
const json = import('../src/editor/json.ts').catch(loadFailure)
const photos = import('../src/editor/photos.ts').catch(loadFailure)

function loadFailure(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
}

test('numeric controls distinguish zero, omitted values and incomplete input', async () => {
  const mod = await input
  assert.ok(mod, 'numeric input is missing')
  const { parseNumeric } = mod
  assert.equal(parseNumeric('0'), 0)
  assert.equal(parseNumeric(''), undefined)
  assert.equal(parseNumeric('  '), undefined)
  assert.equal(parseNumeric('-.25'), -0.25)
  assert.equal(parseNumeric('1.02e+2'), 102)
  for (const text of ['1e', '-', '.', '0x10', 'NaN', '1e999', '2.1abc']) {
    assert.ok(Number.isNaN(parseNumeric(text)), text)
  }
})

test('structured fields reject the wrong shape before replacing a valid draft', async () => {
  const mod = await input
  assert.ok(mod, 'structured input is missing')
  const { validShape } = mod
  assert.ok(validShape('stop', ['END', '\n']))
  assert.ok(!validShape('stop', ['END', 0]))
  assert.ok(validShape('headers', { foo: 'bar' }))
  assert.ok(!validShape('headers', { foo: 0 }))
  assert.ok(!validShape('headers', { foo: 'value\r\nother: value' }))
  assert.ok(validShape('tools', [{ type: 'function' }]))
  assert.ok(!validShape('tools', [null]))
  assert.ok(validShape('extra', { temperature: 0, stream: false }))
  assert.ok(!validShape('extra', null))
  assert.ok(!validShape('schema', []))
  assert.ok(!validShape('raw', 123))
})

test('incompatible parameter choices require correction when switching protocols', async () => {
  const mod = await input
  assert.ok(mod?.parameterIssue, 'parameter conflict detection is missing')
  const issue = mod.parameterIssue
  const d = defaults()
  assert.equal(issue(d), undefined)
  assert.equal(issue({ ...d, params: { stream: true, includeUsage: false } }), undefined)
  assert.equal(issue({ ...d, params: { stream: false, includeUsage: false } }), 'usage')
  assert.equal(issue({ ...d, params: { stream: true, thinking: 'on', effort: 'none' } }), undefined)
  assert.equal(issue({ ...d, params: { stream: true, thinking: 'off', effort: 'high' } }), undefined)
  assert.equal(issue({ ...d, params: { stream: true, thinking: 'off', effort: 'none' } }), undefined)
  assert.equal(issue({ ...d, params: { stream: true, thinking: 'off', budget: 0 } }), 'off')
  assert.equal(issue({ ...d, params: { stream: true, budget: 0 } }), 'budget')
  assert.equal(issue({ ...d, params: { stream: true, budget: 0, thinkingFormat: 'qwen' } }), undefined)
  const messages = { ...d, protocol: 'messages' as const }
  assert.equal(
    issue({ ...messages, params: { stream: true, thinking: 'on', effort: 'none', maxTokens: 2048 } }),
    'on',
  )
  assert.equal(
    issue({ ...messages, params: { stream: true, thinking: 'off', effort: 'high', maxTokens: 2048 } }),
    undefined,
  )
  assert.equal(issue({ ...messages, params: { stream: true, budget: 1024 } }), 'limit')
  assert.equal(issue({ ...messages, params: { stream: true, budget: 1024, maxTokens: 2048 } }), undefined)
  assert.equal(
    issue({ ...messages, params: { stream: true, budget: 1024, effort: 'low', maxTokens: 2048 } }),
    'adaptive',
  )
  assert.equal(issue({ ...messages, params: { stream: true, format: 'json_object' } }), 'format')
  assert.equal(issue({ ...d, protocol: 'responses', params: { stream: true, topK: 0 } }), 'topK')
  assert.equal(issue({ ...d, protocol: 'responses', params: { stream: true, stop: ['END'] } }), 'stop')
})

test('raw stream summary follows the body except for DashScope HTTP streaming', async () => {
  const mod = await input
  assert.ok(mod?.rawStream, 'raw stream detection is missing')
  const d = defaults()
  assert.equal(mod.rawStream(d, { stream: false }), false)
  assert.equal(mod.rawStream(d, {}), undefined)
  assert.equal(mod.rawStream(d, { stream: 'false' }), undefined)
  assert.equal(mod.rawStream({ ...d, protocol: 'dashscope' }, { stream: false }), true)
})

test('JSON errors preserve source and point to the fault even without a V8 position', async () => {
  const mod = await json
  assert.ok(mod, 'JSON validation is missing')
  for (const [text, line, column] of [
    ['{\n  "x": 1,\n}', 3, 1],
    ['{\r\n  "x": nope}', 2, 9],
    ['[true,', 1, 7],
    ['', 1, 1],
    ['{"a":[1,\n  ],"b":2}', 2, 3],
    ['[1,,2]', 1, 4],
    ['{"x": }', 1, 7],
    [' ]', 1, 2],
    ['[[],{ "a" : ["a",false]},]', 1, 26],
  ] as const) {
    const result = mod.parseJson(text)
    assert.deepEqual(result.error, { line, column })
    assert.equal(mod.formatJson(text, 'pretty'), text)
    assert.equal(mod.formatJson(text, 'compact'), text)
  }
})

test('formatting changes whitespace only, including escaped quotes and large integer IDs', async () => {
  const mod = await json
  assert.ok(mod, 'JSON formatting is missing')
  const text = '{ "id" : 9007199254740993,"x":[" \\\",{}",null,false,{}] }'
  const pretty =
    '{\n  "id": 9007199254740993,\n  "x": [\n    " \\\",{}",\n    null,\n    false,\n    {}\n  ]\n}'
  assert.equal(mod.formatJson(text, 'pretty'), pretty)
  assert.equal(mod.formatJson(pretty, 'compact'), '{"id":9007199254740993,"x":[" \\\",{}",null,false,{}]}')
  assert.equal(mod.parseJson('false').value, false)
})

test('syntax highlighting preserves untrusted text, escaped strings and incomplete JSON', async () => {
  const mod = await json
  assert.ok(mod, 'JSON highlighting is missing')
  const source = '{"title": "</pre><script>throw 1</script>", "b\\\"": 12, "x": tr'
  const parts = mod.tokens(source)
  assert.equal(parts.map((p) => p.text).join(''), source)
  assert.deepEqual(
    parts.filter((p) => p.kind === 'key').map((p) => p.text),
    ['"title"', '"b\\\""', '"x"'],
  )
})

test('large inline images in both URL and Messages formats fold without losing other fields', async () => {
  const mod = await json
  assert.ok(mod, 'JSON folding is missing')
  const data = 'A'.repeat(4096)
  const source = JSON.stringify({
    url: `data:image/png;base64,${data}`,
    source: { type: 'base64', data },
    data: 'test',
    stream: false,
  })
  const preview = mod.foldImages(source)
  assert.ok(!preview.includes(data))
  assert.equal(JSON.parse(preview).data, 'test')
  assert.equal(JSON.parse(preview).stream, false)
  assert.equal(JSON.parse(source).source.data, data)
  assert.equal(mod.foldImages('{"data":"short"}'), '{"data":"short"}')
})

test('an 8 MiB base64 payload can be folded within the supported attachment limit', async () => {
  const mod = await json
  assert.ok(mod)
  const source = JSON.stringify({ url: `data:image/webp;base64,${'a'.repeat(8 * 1024 * 1024)}`, stream: true })
  const preview = mod.foldImages(source)
  assert.ok(preview.length < 256)
  assert.equal(JSON.parse(preview).stream, true)
})

test('file signatures decide the image type and reject disguised text', async () => {
  const mod = await photos
  assert.ok(mod, 'image handling is missing')
  assert.equal(mod.photoType(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)), 'image/png')
  assert.equal(mod.photoType(Uint8Array.of(255, 216, 255, 224)), 'image/jpeg')
  assert.equal(mod.photoType(Buffer.from('RIFF1234WEBP')), 'image/webp')
  assert.equal(mod.photoType(Buffer.from('RIFF1234WAVE')), undefined)
  assert.equal(mod.photoType(Buffer.from('<svg/>')), undefined)
})

test('attachment limits include existing images and the tighter Messages limit', async () => {
  const mod = await photos
  assert.ok(mod, 'image limits are missing')
  const size = (mb: number) => ({ size: mb * 1024 * 1024 })
  assert.equal(mod.photoLimit([size(10), size(10)], 'chat'), undefined)
  assert.equal(mod.photoLimit([size(10), size(10), { size: 1 }], 'chat'), 'total')
  assert.equal(mod.photoLimit([size(10.1)], 'responses'), 'single')
  assert.equal(mod.photoLimit([size(6)], 'messages'), 'messages')
  assert.equal(mod.photoLimit(Array(8).fill(size(1)), 'dashscope'), undefined)
  assert.equal(mod.photoLimit(Array(9).fill(size(1)), 'dashscope'), 'count')
})

test('only the built-in unedited text prompt follows the image count', async () => {
  const mod = await photos
  assert.ok(mod, 'image prompt protection is missing')
  const one: Photo = { name: 'a', data: '', size: 1 }
  const two: Photo = { name: 'b', data: '', size: 2 }
  const d = defaults()
  const first = mod.photoPatch(d, [one], false, false)
  assert.equal(first.user, '请用一句话描述这张图片。')
  const next = mod.photoPatch({ ...d, ...first }, [one, two], false, false)
  assert.equal(next.user, '请按顺序描述每张图片。')
  assert.deepEqual(mod.photoPatch({ ...d, ...next }, [two, one], false, false), { images: [two, one] })
  assert.equal(mod.photoPatch({ ...d, ...next }, [], false, false).user, '请只回复 OK')
  assert.deepEqual(mod.photoPatch({ ...d, user: '自写' }, [one], false, false), { images: [one] })
  assert.deepEqual(mod.photoPatch({ ...d, userMode: 'json' }, [one], false, false), { images: [one] })
  assert.deepEqual(mod.photoPatch({ ...d, raw: '{}' }, [one], false, false), { images: [one] })
  assert.deepEqual(mod.photoPatch(d, [one], false, true), { images: [one] })
  assert.equal(mod.photoPatch(defaults(true), [one], true, false).user, 'Describe this image in one sentence.')
})
