/** Optional Host integration test run by the packaged DSH Node runtime. No live profile or network calls. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'

const install = process.env.DSH_INSTALL_DIR
if (!install || !process.versions.electron)
  throw Error('Run this check using the installed DSH Desktop runtime.')
const runtime = createRequire(join(install, 'package.json'))
const { Context } = runtime('@deepseek-ai/cordis')
const { LlmRuntime, LlmAdapter } = runtime('@deepseek-ai/dsh-llm')
const installed = runtime('@deepseek-ai/dsh/package.json')
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const archive = new URL(`../release/${manifest.name}-${manifest.version}.zip`, import.meta.url)
const bytes = await readFile(archive)
const hash = createHash('sha256').update(bytes).digest('hex')
assert.equal((await readFile(new URL(`${archive.href}.sha256`), 'utf8')).split(' ')[0], hash)
const files = unzipSync(bytes)
const pkg = JSON.parse(strFromU8(files['package.json']))
assert.equal(pkg.name, manifest.name)
assert.equal(pkg.version, manifest.version)
const root = await mkdtemp(join(tmpdir(), 'mat-host-check-'))
const fixture = join(root, 'fixture.yml')
const extracted = join(root, 'unpacked')
const draft = {
  url: 'https://example.test/v1',
  protocol: 'chat',
  model: 'local-fixture',
  headers: {},
  timeout: 3,
  system: '',
  user: 'private-test-prompt',
  images: [],
  systemMode: 'text',
  userMode: 'text',
  key: 'mock-credential-test-only',
  params: { temperature: 0, stream: true },
}

// Exercise the installed adapter registry and stream dispatcher without an external provider.
class Echo extends LlmAdapter {
  async *stream(request) {
    assert.equal(request.messages.length, 1)
    assert.equal(request.messages[0].content[0].text, draft.user)
    assert.equal(request.sessionId, undefined)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'OK' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } }
    yield { type: 'usage', usage: { inputTokens: 2, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

async function checkBoot(phase) {
  const ctx = new Context()
  try {
    await ctx.plugin(runtime('@deepseek-ai/dsh-storage').default)
    await ctx.plugin(runtime('@deepseek-ai/dsh-storage-json'), { root: join(root, 'data') })
    await ctx.plugin(runtime('@deepseek-ai/dsh-storage-domain'), { backend: 'json' })
    await ctx.plugin(runtime('@deepseek-ai/dsh-credentials-local').default, { path: fixture, watch: false })
    await ctx.plugin(runtime('@deepseek-ai/dsh-client-connection'))
    await ctx.plugin(LlmRuntime)
    ctx.llm.registerAdapter(['local-demo'], new Echo())
    ctx.provide('modelController', {
      catalog: async () => ({ groups: [{ id: 'local-demo', models: [{ id: draft.model, name: 'Test' }] }] }),
    })
    const plugin = await import(pathToFileURL(join(extracted, pkg.exports['.'])).href)
    const fiber = ctx.plugin(plugin)
    await fiber
    const bridge = ctx.connection.createSharedFetchHandler('/api')
    async function post(path, body = {}) {
      const req = new Request(`http://localhost/api/model-api-test/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      return bridge.fetch(req, ctx.connection.browserPeer)
    }
    async function read(path, body) {
      const response = await post(path, body)
      const result = await response.json()
      assert.equal(response.status, 200, result.error)
      assert.ok(!JSON.stringify(result).includes(draft.key), 'credential leaked in response')
      return result
    }
    const library = await read('library')
    assert.equal(library.models.length, phase === 1 ? 0 : 1)
    const managed = { ...draft, url: '', key: '', provider: 'local-demo' }
    const reply = await post('run', { id: 'smoke', draft: managed })
    assert.equal(reply.status, 200)
    const events = (await reply.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    assert.equal(events.at(-1).outcome.status, 'success', events.at(-1).outcome.error)
    assert.equal(events.at(-1).outcome.text, 'OK')
    assert.equal(events.at(-1).outcome.usage.total, 3)
    assert.equal(events[0].piece.value, 'OK')
    if (phase === 1) {
      const saved = await read('library', { op: 'save', revision: 0, name: 'Demo', draft, remember: true })
      assert.equal(saved.connections[0].hasKey, true)
      assert.ok(!JSON.stringify(saved).includes(draft.user))
    } else {
      const [model] = library.models
      const selected = {
        ...draft,
        key: '',
        stored: true,
        modelId: model.id,
        modelVersion: model.recordVersion,
        connectionId: model.connectionId,
        connectionVersion: library.connections[0].recordVersion,
        revision: library.revision,
      }
      const withTemplate = await read('library', {
        op: 'template',
        revision: library.revision,
        template: { id: '', name: 'Sample', system: '', user: 'demo', systemMode: 'text', userMode: 'text' },
      })
      // A queued run remains valid if the only edit was to an unrelated template.
      const preview = await read('preview', { draft: selected })
      assert.equal(preview.headers.Authorization, 'Bearer <API_KEY>')
      const exported = await read('export')
      assert.ok(!JSON.stringify(exported).includes(draft.user))
      assert.equal(exported.templates, undefined)
      const updated = await read('library', {
        op: 'save',
        revision: withTemplate.revision,
        draft: { ...selected, revision: withTemplate.revision },
        name: 'Demo',
        clearKey: true,
      })
      assert.equal(updated.connections[0].hasKey, false)
      assert.equal((await ctx.credentials.listRecords()).length, 0)
      assert.equal((await post('preview', { draft: selected })).status, 400)
    }
    await fiber.dispose()
    assert.equal((await post('library')).status, 404)
  } finally {
    await ctx.fiber.dispose()
  }
}

try {
  for (const [file, content] of Object.entries(files)) {
    const out = resolve(extracted, file)
    assert.ok(out.startsWith(extracted + sep))
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, content)
  }
  await checkBoot(1)
  await checkBoot(2)
  console.log(
    `PASS DSH ${installed.version} · ZIP ${hash} · offline LLM stream, save, reopen, preview, export, forget and unload`,
  )
} finally {
  assert.equal(dirname(root), tmpdir())
  assert.ok(basename(root).startsWith('mat-host-check-'))
  await rm(root, { recursive: true, force: true })
}
