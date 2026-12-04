// Append-only log of who made what in a project (human edits, AI drafts, generated assets).
// It is the evidence of human creative contribution, so it must never hold secrets.
import fs from 'node:fs'
import path from 'node:path'

export const PROVENANCE_FILE = 'provenance.jsonl'

/** Replace every occurrence of a secret (API key...) anywhere in a value with "[redacted]". */
export function scrub(value, secrets = []) {
  const list = secrets.filter((s) => typeof s === 'string' && s.length >= 6)
  if (!list.length) return value
  const clean = (v) => {
    if (typeof v === 'string') return list.reduce((acc, s) => acc.split(s).join('[redacted]'), v)
    if (Array.isArray(v)) return v.map(clean)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]))
    return v
  }
  return clean(value)
}

/**
 * @param {string} projectDir
 * @param {{ secrets?: string[], now?: () => Date }} [opts]
 */
export function createProvenance(projectDir, { secrets = [], now = () => new Date() } = {}) {
  const file = path.join(projectDir, PROVENANCE_FILE)
  return {
    file,
    append(entry) {
      if (!entry || typeof entry.type !== 'string') throw new TypeError('provenance entry needs a type')
      const record = scrub({ ts: now().toISOString(), ...entry }, secrets)
      fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8')
      return record
    },
    read() {
      if (!fs.existsSync(file)) return []
      return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
        try { return JSON.parse(line) } catch { return { type: 'corrupt', raw: line } }
      })
    },
  }
}
