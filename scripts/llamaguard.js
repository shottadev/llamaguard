#!/usr/bin/env node
/**
 * LlamaGuard.SOL — One-command launcher.
 *
 * Spawns the proxy (:8802) and the web UI (:3000), then opens the browser.
 *
 *   node scripts/llamaguard.js        (= npm run dev from examples/llamaguard)
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { platform } from 'node:os'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const lgDir = join(root)
const url = 'http://localhost:3000'

// Fail fast on an unsupported Node (needs Node 20+).
const nodeMajor = Number(process.versions.node.split('.')[0])
if (nodeMajor < 20) {
  console.error(`[llamaguard] Node ${process.version} detected — this kit needs Node 20+.`)
  process.exit(1)
}

// Install deps on first run so a cold checkout works.
if (!existsSync(join(lgDir, 'node_modules'))) {
  console.log('[llamaguard] installing deps …')
  spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: lgDir, shell: true, stdio: 'inherit' })
}

// Start the proxy first, then the web UI.
const proxy = spawn('npm', ['run', 'proxy'], { cwd: lgDir, shell: true, stdio: 'inherit' })
// Give the proxy a moment to start, then launch the web UI.
setTimeout(() => {
  const web = spawn('npm', ['run', 'web'], { cwd: lgDir, shell: true, stdio: 'inherit' })

  // Open the browser after the web server is up.
  setTimeout(() => {
    const [cmd, args] =
      platform() === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : platform() === 'darwin' ? ['open', [url]]
      : ['xdg-open', [url]]
    spawn(cmd, args, { shell: true, stdio: 'ignore' })
    console.log(`\n[llamaguard] opened ${url} — LlamaGuard.SOL (proxy on :8802).\n`)
  }, 2000)

  const stop = () => { proxy.kill(); web.kill(); process.exit(0) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}, 2000)
