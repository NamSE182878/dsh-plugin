// One command for: test -> bump version -> commit + push this repo -> release the plugin to its own repo.
//
//   npm run ship <plugin-folder> "commit message"
//   npm run ship dsh-session-delete "Them nut xoa nhanh"
//   npm run ship dsh-session-delete --minor "Tinh nang moi"     (0.2.3 -> 0.3.0)
//   npm run ship dsh-session-delete --major "Thay doi lon"      (0.3.0 -> 1.0.0)
//
// The version is bumped automatically (patch by default) when plugins/<plugin> changed since its
// last release tag "<plugin>@<version>". With no plugin changes nothing is bumped or released.
// Stops at the first failing step; nothing is pushed if a test fails.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { changedSince, lastReleaseTag, nextVersion, readVersion, root, writeVersion } from './version.mjs'

const args = process.argv.slice(2)
const kind = args.includes('--major') ? 'major' : args.includes('--minor') ? 'minor' : 'patch'
const [name, ...rest] = args.filter((a) => !/^--(major|minor|patch)$/.test(a))
const message = rest.join(' ').trim()
const fail = (msg) => { console.error(`\nship: ${msg}`); process.exit(1) }

if (!name || !message) fail('usage: npm run ship <plugin-folder> [--minor|--major] "commit message"')
if (!fs.existsSync(path.join(root, 'plugins', name, 'package.json'))) fail(`plugins/${name} not found`)

const run = (label, cmd, cmdArgs) => {
  console.log(`\n=== ${label}`)
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: false, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  if (r.status !== 0) fail(`${label} failed, stopped here.`)
}
const out = (cmd, cmdArgs) => spawnSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8' }).stdout.trim()

run('1/4 test', process.execPath, ['scripts/test-all.mjs'])

console.log('\n=== 2/4 version')
const tag = lastReleaseTag(name)
const changed = changedSince(name, tag)
const current = readVersion(name)
let version = current
if (!changed) {
  console.log(`${name} has no changes since ${tag}; version stays ${current} and nothing will be released.`)
} else if (tag && tag !== `${name}@${current}`) {
  console.log(`version already changed by hand (${tag} -> ${current}); keeping ${current}.`)
} else {
  version = nextVersion(current, kind)
  writeVersion(name, version)
  console.log(`${current} -> ${version} (${kind})`)
}

console.log('\n=== 3/4 commit + push dsh-plugin')
spawnSync('git', ['add', '-A'], { cwd: root, stdio: 'inherit' })
if (out('git', ['status', '--porcelain'])) {
  const full = changed ? `${message}\n\n${name} ${version}` : message
  run('git commit', 'git', ['commit', '-m', full])
} else {
  console.log('nothing new to commit, continuing')
}
run('git push', 'git', ['push'])
run('git push tags', 'git', ['push', 'origin', '--tags'])

if (!changed) {
  console.log(`\nship: done. dsh-plugin pushed; ${name} ${version} was already live, no release needed.`)
  process.exit(0)
}
run('4/4 release', process.execPath, ['scripts/release.mjs', name])
console.log(`\nship: done. ${name} ${version} is live.`)
