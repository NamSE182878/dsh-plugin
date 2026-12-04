// script.md is the single source of truth. The user may edit it in any editor or in chat.
// Every read compares it with the last version the plugin saw; a difference is a human edit
// and is logged (with a diff) to provenance as evidence of human authorship.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MAX_DIFF_LINES = 400

export const hashText = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)

/** Minimal line diff: lines prefixed with "-" (removed) or "+" (added). */
export function lineDiff(before, after) {
  const A = before.split(/\r?\n/); const B = after.split(/\r?\n/)
  let s = 0
  while (s < A.length && s < B.length && A[s] === B[s]) s++
  let ea = A.length; let eb = B.length
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb-- }
  const a = A.slice(s, ea); const b = B.slice(s, eb)
  let lines
  if (a.length * b.length > 250000) {
    lines = [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)]
  } else {
    const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
    lines = []
    let i = 0; let j = 0
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) lines.push(`-${a[i++]}`)
      else lines.push(`+${b[j++]}`)
    }
    while (i < a.length) lines.push(`-${a[i++]}`)
    while (j < b.length) lines.push(`+${b[j++]}`)
  }
  return {
    startLine: s + 1,
    added: lines.filter((l) => l[0] === '+').length,
    removed: lines.filter((l) => l[0] === '-').length,
    lines: lines.slice(0, MAX_DIFF_LINES),
    truncated: lines.length > MAX_DIFF_LINES,
  }
}

const paths = (dir) => ({ script: path.join(dir, 'script.md'), state: path.join(dir, '.state', 'script.json') })

function loadState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

function saveState(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ hash: hashText(text), text }))
}

/**
 * Read script.md; log a human edit if it changed since the plugin last saw it.
 * @returns {{ text: string, hash: string, humanEdit: null | ReturnType<typeof lineDiff> }}
 */
export function readScript(dir, provenance) {
  const p = paths(dir)
  if (!fs.existsSync(p.script)) throw new Error('script.md not found')
  const text = fs.readFileSync(p.script, 'utf8')
  const hash = hashText(text)
  const state = loadState(p.state)
  let humanEdit = null
  if (!state) {
    provenance?.append({ type: 'script-baseline', author: 'human', hash })
  } else if (state.hash !== hash) {
    humanEdit = lineDiff(state.text, text)
    provenance?.append({ type: 'script-edit', author: 'human', from: state.hash, to: hash, diff: humanEdit })
  }
  if (!state || humanEdit) saveState(p.state, text)
  return { text, hash, humanEdit }
}

/**
 * Overwrite script.md. `baseHash` must match the file on disk, so edits the user made
 * after the caller last read the script are never silently thrown away.
 */
export function writeScript(dir, provenance, { text, baseHash, author = 'ai', note }) {
  if (typeof text !== 'string' || !text.trim()) throw new TypeError('text is required')
  if (!['ai', 'human'].includes(author)) throw new TypeError('author must be ai or human')
  const current = readScript(dir, provenance)
  if (baseHash !== current.hash) {
    const err = new Error(`script.md changed (now ${current.hash}, you had ${baseHash}). Read it again and merge the user's edits before writing.`)
    err.code = 'CONFLICT'
    err.currentHash = current.hash
    throw err
  }
  if (text === current.text) return { hash: current.hash, changed: false }
  const p = paths(dir)
  const diff = lineDiff(current.text, text)
  fs.writeFileSync(p.script, text, 'utf8')
  const hash = hashText(text)
  saveState(p.state, text)
  provenance?.append({ type: 'script-write', author, from: current.hash, to: hash, diff, ...(note ? { note } : {}) })
  return { hash, changed: true, diff }
}
