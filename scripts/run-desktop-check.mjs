import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Use Desktop's ASAR-aware Node, with no profile, browser or model session.
const runtime = process.env.DSH_NODE_EXECUTABLE
if (!runtime || !process.env.DSH_INSTALL_DIR) throw Error('Run inside a DSH Desktop development session.')
const script = fileURLToPath(new URL('./check-desktop.mjs', import.meta.url))
const result = spawnSync(runtime, [script], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  windowsHide: true,
  timeout: 30000,
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
