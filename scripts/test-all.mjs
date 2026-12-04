// Run each plugin's tests from inside its own folder (tests use relative paths).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..', 'plugins')
let failed = 0
for (const name of fs.readdirSync(root)) {
  const dir = path.join(root, name)
  const tests = path.join(dir, 'tests')
  if (!fs.existsSync(tests)) continue
  const files = fs.readdirSync(tests).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join('tests', f))
  if (!files.length) continue
  console.log(`\n=== ${name}`)
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: dir, stdio: 'inherit' })
  if (r.status !== 0) failed++
}
// Repo-level tests (release tooling).
const own = path.resolve(import.meta.dirname, '..', 'tests')
if (fs.existsSync(own)) {
  const files = fs.readdirSync(own).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join('tests', f))
  if (files.length) {
    console.log('\n=== tooling')
    const r = spawnSync(process.execPath, ['--test', ...files], { cwd: path.dirname(own), stdio: 'inherit' })
    if (r.status !== 0) failed++
  }
}
process.exit(failed ? 1 : 0)
