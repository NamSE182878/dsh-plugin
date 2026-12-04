// Publish one plugin folder to its own GitHub repository, with the plugin at that repo's root,
// so people can install it from a short link (https://github.com/<you>/<plugin>).
//
//   npm run release <plugin-folder>        e.g.  npm run release dsh-session-delete
//
// The target repo comes from "repository.url" in plugins/<plugin-folder>/package.json.
// History is kept (git subtree split), so each release is a normal fast-forward push.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { changedSince, root, tagFor } from './version.mjs'

const name = process.argv[2]
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
const fail = (msg) => { console.error(`release: ${msg}`); process.exit(1) }

if (!name) fail('usage: npm run release <plugin-folder>')
const dir = path.join(root, 'plugins', name)
const manifestFile = path.join(dir, 'package.json')
if (!fs.existsSync(manifestFile)) fail(`plugins/${name}/package.json not found`)
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
const url = String(manifest.repository?.url ?? '').replace(/^git\+/, '')
if (!/^https:\/\/github\.com\/[^/]+\/[^/]+(\.git)?$/.test(url)) fail(`set "repository.url" in plugins/${name}/package.json to https://github.com/<you>/<repo>.git`)
if (manifest.dsh?.bundle?.patch === undefined) fail('package.json has no dsh.bundle.patch, DSH would refuse it')

if (git('status', '--porcelain', '--', `plugins/${name}`)) fail(`plugins/${name} has uncommitted changes; commit them first`)

// The same version must never be released twice with different code.
const tag = tagFor(name, manifest.version)
const tagExists = git('tag', '--list', tag) !== ''
if (tagExists && changedSince(name, tag)) {
  fail(`${tag} was already released with different code; bump "version" (npm run ship does this for you).`)
}

console.log(`release: ${manifest.name}@${manifest.version} -> ${url}`)
const commit = git('subtree', 'split', `--prefix=plugins/${name}`)
console.log(`release: split commit ${commit}`)
try {
  execFileSync('git', ['push', url, `${commit}:refs/heads/main`], {
    cwd: root, stdio: 'inherit', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
} catch {
  fail('push was rejected. If the target repo has commits that did not come from this script, pull them in or ask before force-pushing.')
}
// Record the release on this repo so the next `ship` knows what changed since.
if (!tagExists) {
  git('tag', tag)
  try {
    execFileSync('git', ['push', 'origin', `refs/tags/${tag}`], { cwd: root, stdio: 'inherit', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  } catch { console.warn(`release: tag ${tag} created locally but could not be pushed; run: git push origin ${tag}`) }
}
console.log(`release: done (${tag}). Install link: ${url.replace(/\.git$/, '')}`)
