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
const { evaluatePluginCompatibility } = runtime('@deepseek-ai/dsh-app-boot')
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
// Loading a module in plain Cordis skips Desktop's version gate. Check both installation paths first.
for (const candidate of [pkg, manifest]) {
  assert.equal(evaluatePluginCompatibility(candidate), undefined, 'Desktop would reject this plugin')
  for (const version of ['0.3.0-rc.3', '0.3.0-rc.4', '0.4.0-alpha.1']) {
    assert.equal(evaluatePluginCompatibility(candidate, {}, version), undefined, `Unsupported DSH ${version}`)
  }
  for (const version of ['0.3.0-rc.2', '0.4.0-alpha.0', '0.5.0-alpha.1']) {
    assert.ok(evaluatePluginCompatibility(candidate, {}, version), `Unexpected support for DSH ${version}`)
  }
}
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
      catalog: async () => ({
        groups: [{ id: 'local-demo', models: [{ id: draft.model, name: 'Test' }, { id: 'other' }] }],
      }),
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
    const catalogIds = (await read('catalog')).map((m) => `dsh:${JSON.stringify([m.provider, m.id])}`).reverse()
    const catalogGroup = 'catalog:DSH · local-demo'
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
      const ordered = await read('library', { op: 'reorderCatalog', revision: saved.revision, ids: catalogIds })
      await read('library', {
        op: 'reorder',
        kind: 'groups',
        revision: ordered.revision,
        ids: [catalogGroup, ...saved.groupOrder],
      })
    } else {
      const [model] = library.models
      assert.deepEqual(library.catalogOrder, catalogIds)
      assert.deepEqual(library.groupOrder, [catalogGroup, `connection:${model.connectionId}`])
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
      assert.deepEqual(preview.body.stream_options, { include_usage: true })
      const exported = await read('export')
      assert.ok(!JSON.stringify(exported).includes(draft.user))
      assert.equal(exported.templates, undefined)
      // Two models share the fixture. Renaming the alias keeps the queued draft usable.
      const added = await read('library', {
        op: 'save',
        revision: withTemplate.revision,
        draft: {
          ...selected,
          revision: withTemplate.revision,
          model: 'second',
          modelId: undefined,
          modelVersion: undefined,
        },
        name: 'Second',
        connectionName: 'Local test',
      })
      const ids = added.models.map((m) => m.id)
      assert.deepEqual(added.modelOrder, [...ids].reverse())
      const shared = await read('library', { op: 'reorder', kind: 'models', revision: added.revision, ids })
      assert.deepEqual(shared.modelOrder, ids)
      assert.deepEqual(shared.catalogOrder, catalogIds)
      assert.deepEqual(shared.groupOrder, library.groupOrder)
      assert.equal(shared.connections.length, 1)
      assert.equal(shared.models.length, 2)
      assert.equal((await read('preview', { draft: selected })).headers.Authorization, 'Bearer <API_KEY>')
      const move = {
        op: 'save',
        revision: shared.revision,
        name: 'Demo',
        draft: { ...selected, revision: shared.revision, url: 'https://second.test/v1', stored: false },
      }
      assert.equal((await post('library', move)).status, 400)
      assert.deepEqual(await read('library'), shared)
      assert.equal((await ctx.credentials.listRecords()).length, 1)
      const split = await read('library', {
        ...move,
        connectionName: 'Independent',
        draft: { ...move.draft, connectionId: undefined, connectionVersion: undefined },
      })
      assert.equal(split.models.length, 2)
      assert.equal(split.connections.length, 2)
      assert.equal(split.connections[0].url, draft.url)
      assert.equal(split.connections[0].hasKey, true)
      assert.equal(split.connections[1].url, move.draft.url)
      assert.equal(split.connections[1].hasKey, false)
      assert.equal(split.models[1].connectionId, shared.connections[0].id)
      const sibling = {
        ...selected,
        modelId: split.models[1].id,
        modelVersion: split.models[1].recordVersion,
        model: 'second',
        revision: split.revision,
      }
      assert.equal((await read('preview', { draft: sibling })).headers.Authorization, 'Bearer <API_KEY>')
      const updated = await read('library', {
        op: 'save',
        revision: split.revision,
        draft: sibling,
        name: 'Second',
        clearKey: true,
      })
      assert.equal(updated.connections[0].hasKey, false)
      assert.equal((await ctx.credentials.listRecords()).length, 0)
      assert.equal((await post('preview', { draft: sibling })).status, 400)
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
    `PASS DSH ${installed.version} · ZIP ${hash} · version gate, offline stream, save, reorder, reopen, preview, export, shared update guard, separate connection, forget and unload`,
  )
} finally {
  assert.equal(dirname(root), tmpdir())
  assert.ok(basename(root).startsWith('mat-host-check-'))
  await rm(root, { recursive: true, force: true })
}
