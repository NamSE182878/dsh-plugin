// Version helpers shared by ship.mjs and release.mjs.
// A released version is recorded as the git tag "<plugin-folder>@<version>" on this repo.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const root = path.resolve(import.meta.dirname, '..')
export const tagFor = (name, version) => `${name}@${version}`

const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' })

/** @returns {string} next semver for "patch" | "minor" | "major". */
export function nextVersion(version, kind = 'patch') {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!m) throw new Error(`version "${version}" is not x.y.z`)
  const [maj, min, pat] = m.slice(1).map(Number)
  if (kind === 'major') return `${maj + 1}.0.0`
  if (kind === 'minor') return `${maj}.${min + 1}.0`
  if (kind === 'patch') return `${maj}.${min}.${pat + 1}`
  throw new Error(`unknown bump kind "${kind}"`)
}

export function manifestPath(name) { return path.join(root, 'plugins', name, 'package.json') }
export function readVersion(name) { return JSON.parse(fs.readFileSync(manifestPath(name), 'utf8')).version }

/** Rewrite only the "version" value so the rest of package.json keeps its formatting. */
export function writeVersion(name, version) {
  const file = manifestPath(name)
  const text = fs.readFileSync(file, 'utf8')
  const next = text.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`)
  if (next === text) throw new Error(`could not update version in ${file}`)
  fs.writeFileSync(file, next)
}

/** Most recent release tag of this plugin, or null. */
export function lastReleaseTag(name) {
  const r = git(['tag', '--list', `${name}@*`, '--sort=-v:refname'])
  return r.stdout.split('\n').map((s) => s.trim()).find(Boolean) ?? null
}

/** Whether plugins/<name> differs (committed or not) from the given tag; true when there is no tag. */
export function changedSince(name, tag) {
  if (!tag) return true
  const dir = `plugins/${name}`
  const committed = git(['diff', '--quiet', tag, '--', dir]).status !== 0
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', dir]).stdout.trim() !== ''
  return committed || untracked
}
