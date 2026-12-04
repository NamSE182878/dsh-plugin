// Pending deletions: sessions DSH was still holding when the user pressed Delete.
// They were archived (so DSH will not reopen them) and are moved to the Recycle Bin
// when the plugin starts with the next DSH launch, before anyone can open them again.
import fs from 'node:fs'
import path from 'node:path'
import { SESSION_ID } from './scan.js'

/** @returns {{ sessionId: string, requestedAt: string }[]} */
export function readPending(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(list) ? list.filter((e) => typeof e?.sessionId === 'string' && SESSION_ID.test(e.sessionId)) : []
  } catch { return [] }
}

/** Atomic write (temp file + rename) so a crash never leaves a half-written queue. */
export function writePending(file, list) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (list.length === 0) { fs.rmSync(file, { force: true }); return }
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2))
  fs.renameSync(tmp, file)
}

export function addPending(file, sessionId, now = new Date()) {
  const list = readPending(file)
  if (!list.some((e) => e.sessionId === sessionId)) list.push({ sessionId, requestedAt: now.toISOString() })
  writePending(file, list)
}

function archivedIds(root) {
  try {
    const index = JSON.parse(fs.readFileSync(path.join(root, 'storages', 'workspace.json'), 'utf8'))
    return new Set(index?.global?.archivedSessionIds ?? [])
  } catch { return null }
}

/**
 * Process the queue once.
 *  - session no longer on disk → dropped (already gone);
 *  - session no longer archived → dropped (the user unarchived it: changed their mind);
 *  - moved to the Recycle Bin → dropped;
 *  - still locked or failed → kept for the next start.
 * @param {{ root: string, file: string, locate: (id: string) => Promise<string|null>, trashOne: (id: string, dir: string) => Promise<{status: string, error?: string}> }} deps
 * @returns {Promise<{ sessionId: string, outcome: 'trashed'|'gone'|'cancelled'|'kept', error?: string }[]>}
 */
export async function processPending({ root, file, locate, trashOne }) {
  const list = readPending(file)
  if (list.length === 0) return []
  const archived = archivedIds(root)
  const results = []
  const keep = []
  for (const entry of list) {
    const dir = await locate(entry.sessionId)
    if (dir === null) { results.push({ sessionId: entry.sessionId, outcome: 'gone' }); continue }
    if (archived !== null && !archived.has(entry.sessionId)) {
      results.push({ sessionId: entry.sessionId, outcome: 'cancelled' }); continue
    }
    const r = await trashOne(entry.sessionId, dir)
    if (r.status === 'ok') results.push({ sessionId: entry.sessionId, outcome: 'trashed' })
    else { keep.push(entry); results.push({ sessionId: entry.sessionId, outcome: 'kept', error: r.error }) }
  }
  writePending(file, keep)
  return results
}
