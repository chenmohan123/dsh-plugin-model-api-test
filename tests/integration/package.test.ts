import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

test('release includes both localized illustrations and guides without shipping design drafts', async () => {
  const { pack } = await import('../../scripts/pack.mjs')
  const files = unzipSync((await pack()).bytes)
  const pkg = JSON.parse(strFromU8(files['package.json']))
  for (const suffix of ['', '.en']) {
    const image = `docs/quick-test${suffix}.png`
    assert.ok(files[image]?.length, `missing ${image} in installation archive`)
    assert.equal(Buffer.from(files[image].subarray(0, 8)).toString('hex'), '89504e470d0a1a0a')
    for (const guide of ['guide', 'protocols']) {
      const path = `docs/${guide}${suffix}.md`
      assert.ok(files[path]?.length, `missing ${path} in installation archive`)
    }
  }
  assert.ok(!Object.keys(files).some((name) => /^docs\/(ui|superpowers)\//.test(name)))
  const home = new URL(pkg.homepage)
  assert.equal(home.origin, 'https://github.com')
  assert.equal(pkg.repository.url, `git+${home.origin}${home.pathname}.git`)
  assert.equal(pkg.bugs.url, `${home.origin}${home.pathname}/issues`)
})

test('release contains only installable runtime and public materials, with a reproducible checksum', async (t) => {
  const { pack } = await import('../../scripts/pack.mjs')
  const { name, bytes, sha } = await pack()
  assert.equal(sha, createHash('sha256').update(bytes).digest('hex'))
  assert.equal((await pack()).sha, sha)
  const files = unzipSync(bytes)
  const pkg = JSON.parse(strFromU8(files['package.json']))
  assert.equal(name, `${pkg.name}-${pkg.version}.zip`)
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.devDependencies, undefined)
  assert.equal(pkg.scripts, undefined)
  for (const path of [pkg.exports['.'], pkg.exports['./client'], pkg.exports['./icon'], pkg.dsh.bundle.patch])
    assert.ok(files[path.slice(2)]?.length)
  for (const locale of ['zh', 'en']) assert.ok(JSON.parse(strFromU8(files[`locale/${locale}.json`])).meta.title)
  assert.ok(
    !Object.keys(files).some(
      (x) =>
        x.startsWith('tests/') ||
        x.startsWith('src/') ||
        x.includes('node_modules') ||
        x.includes('..') ||
        x.startsWith('/'),
    ),
  )
  const root = await mkdtemp(join(tmpdir(), 'mat-release-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true })
    await writeFile(join(root, file), content)
  }
  const host = await import(pathToFileURL(join(root, pkg.exports['.'])).href)
  const routes = new Map(),
    cleanups: Function[] = []
  await host.apply({
    connection: { fetch: { register: (r: any) => routes.set(r.path, r) } },
    storageDomain: {
      open: async (spec: any) => {
        assert.match(spec.name, /^[a-z][a-z0-9_]*$/)
        return { global: { get: () => spec.global.initial }, close: async () => {} }
      },
    },
    effect: (fn: Function) => cleanups.push(fn()),
    get: () => undefined,
  })
  const library = routes.get('/api/model-api-test/library')
  const response = await library.fetch(
    new Request('http://localhost/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  )
  assert.deepEqual((await response.json()).models, [])
  for (const cleanup of cleanups) await cleanup()
})

test('built client registers the same unique panel key in both DSH slots', async () => {
  const require = createRequire(import.meta.url)
  const manifest = require('../../package.json')
  const client = await build({
    bundle: true,
    write: false,
    entryPoints: ['src/client/index.tsx'],
    external: ['react'],
    metafile: true,
    loader: { '.css': 'text' },
  })
  const externals = Object.values(client.metafile!.outputs).flatMap((o) =>
    o.imports.filter((i) => i.external).map((i) => i.path),
  )
  assert.deepEqual([...new Set(externals)], ['react'])
  let plugin: any
  const registry: any[] = []
  const previous = (globalThis as any).window
  try {
    // Verify registration only. No rendering or browser emulation is performed.
    ;(globalThis as any).window = {
      __ModuleLoader__: {
        load: (x: any) => {
          plugin = x
        },
      },
    }
    await import(new URL('../../dist/client.js', import.meta.url).href)
    assert.equal(plugin.id, manifest.name)
    const entry = plugin.factory((id: string) => {
      assert.equal(id, 'react')
      return {}
    })
    const locale = { active: 'zh' }
    entry.apply({
      locale: { getLocale: () => locale },
      slots: {
        inject: (_: string, cb: Function) => cb(),
        register: (options: any, component: any) => {
          assert.equal(typeof component, 'function')
          registry.push(options)
        },
      },
    })
    const main = registry.find((r) => r.name === 'main'),
      icon = registry.find((r) => r.name === 'sidebar.panellist')
    assert.equal(main.key, 'model-api-test')
    assert.equal(icon.id, main.key)
    assert.equal(icon.label(), '模型测试')
    locale.active = 'en'
    assert.equal(icon.label(), 'Model API test')
  } finally {
    if (previous === undefined) delete (globalThis as any).window
    else (globalThis as any).window = previous
  }
})
