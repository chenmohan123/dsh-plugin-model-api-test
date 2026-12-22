import { zipSync, strToU8 } from 'fflate'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = new URL('../', import.meta.url)
const publicFiles = [
  'dist/index.js',
  'dist/client.js',
  'locale/zh.json',
  'locale/en.json',
  'icon.svg',
  'cordis.patch.yml',
  'LICENSE',
  'README.md',
  'README.en.md',
  'THIRD_PARTY_NOTICES.md',
  'CHANGELOG.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'docs/quick-test.png',
  'docs/quick-test.en.png',
  'docs/guide.md',
  'docs/guide.en.md',
  'docs/protocols.md',
  'docs/protocols.en.md',
  'docs/development.md',
]

export async function pack() {
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  delete manifest.devDependencies
  delete manifest.scripts
  manifest.files = publicFiles
  const repo = process.env.GITHUB_REPOSITORY
  if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo)) {
    manifest.homepage = `https://github.com/${repo}`
    manifest.repository = { type: 'git', url: `git+${manifest.homepage}.git` }
    manifest.bugs = { url: `${manifest.homepage}/issues` }
  }
  const files = { 'package.json': strToU8(JSON.stringify(manifest, null, 2) + '\n') }
  for (const file of publicFiles) files[file] = new Uint8Array(await readFile(new URL(file, root)))
  const bytes = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) })
  const name = `${manifest.name}-${manifest.version}.zip`
  return { name, bytes, sha: createHash('sha256').update(bytes).digest('hex') }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { name, bytes, sha } = await pack()
  const folder = new URL('release/', root)
  await mkdir(folder, { recursive: true })
  await writeFile(new URL(name, folder), bytes)
  await writeFile(new URL(`${name}.sha256`, folder), `${sha}  ${name}\n`)
  console.log(`${name} (${bytes.length} bytes) SHA-256 ${sha}`)
}
