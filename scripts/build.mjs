import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const options = { bundle: true, target: 'es2022', legalComments: 'inline', logLevel: 'info' }
await build({
  ...options,
  entryPoints: ['src/host/index.ts'],
  platform: 'node',
  format: 'esm',
  outfile: 'dist/index.js',
})
await build({
  ...options,
  entryPoints: ['src/client/index.tsx'],
  platform: 'browser',
  format: 'cjs',
  external: ['react'],
  loader: { '.css': 'text' },
  outfile: 'dist/client.js',
  banner: {
    js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(manifest.name)}, factory(require) { const module = {exports:{}};`,
  },
  footer: { js: 'return module.exports; }});' },
})
