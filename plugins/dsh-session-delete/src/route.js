// Host route behind the "Delete session" menu item: move ONE session (folder + cache file)
// to the Windows Recycle Bin, or, when DSH still holds the session's files, put it on the
// pending queue that is processed at the next DSH start. Never touches workspace.json or project folders.
import fs from 'node:fs'
import path from 'node:path'
import { SESSION_ID } from './scan.js'
import { assertInside, moveToRecycleBin } from './trash.js'
import { addPending } from './queue.js'

/** Absolute registration path; the browser calls the document-relative form. */
export const DELETE_PATH = '/api/namse182878-session-delete.delete'
export const DELETE_ROUTE = DELETE_PATH.slice(1)

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
})

/** Find the session folder: prefer the persistence backend's own location, else search ~/.dsh/sessions. */
export async function locateSession({ root, persistence, sessionId, signal }) {
  const sessionsDir = path.join(root, 'sessions')
  try {
    const stat = await persistence?.stat(sessionId, { signal })
    const file = stat?.location?.path
    if (typeof file === 'string') {
      const dir = path.dirname(file)
      if (path.basename(dir) === sessionId) return dir
    }
  } catch { /* fall back to directory search */ }
  if (!fs.existsSync(sessionsDir)) return null
  for (const group of fs.readdirSync(sessionsDir, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    const dir = path.join(sessionsDir, group.name, sessionId)
    if (fs.existsSync(dir)) return dir
  }
  return null
}

/**
 * Move one located session folder and its projection cache to the Recycle Bin.
 * @returns {Promise<{ status: 'ok', trashed: number } | { status: 'locked' | 'forbidden' | 'error', error: string }>}
 */
export async function trashSession({ root, dir, sessionId, trash = moveToRecycleBin, signal }) {
  const sessionsDir = path.join(root, 'sessions')
  const cacheFile = path.join(root, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`)
  let targets
  try {
    targets = [assertInside(sessionsDir, dir)]
    if (fs.existsSync(cacheFile)) targets.push(assertInside(path.dirname(cacheFile), cacheFile))
  } catch (error) {
    return { status: 'forbidden', error: error.message }
  }
  let results
  try { results = await trash(targets, { signal }) } catch (error) {
    return { status: 'error', error: `Recycle Bin move failed: ${error.message}` }
  }
  if (results[0] && !results[0].ok) {
    // The session folder itself could not move: DSH still holds its write lock.
    return { status: 'locked', error: results[0].error ?? 'in use' }
  }
  const group = path.dirname(dir)
  try { if (fs.readdirSync(group).length === 0) fs.rmdirSync(group) } catch { /* keep */ }
  return { status: 'ok', trashed: results.filter((r) => r.ok).length }
}

/**
 * Body: { sessionId, schedule?: boolean }.
 *  - default: move now → 200 { ok }, or 409 { locked: true } when DSH still holds the session.
 *  - schedule: true → add to the pending queue (processed at next DSH start) → 202 { scheduled: true }.
 * @param {{ root: string, queueFile: string, persistence?: any, trash?: typeof moveToRecycleBin }} deps
 * @returns {(request: Request) => Promise<Response>}
 */
export function createDeleteHandler({ root, queueFile, persistence, trash = moveToRecycleBin }) {
  return async (request) => {
    if (request.method !== 'POST') return json(405, { error: 'POST only' })
    let body
    try { body = await request.json() } catch { return json(400, { error: 'invalid JSON body' }) }
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return json(400, { error: 'invalid sessionId' })

    const dir = await locateSession({ root, persistence, sessionId, signal: request.signal })
    if (dir === null) return json(404, { error: 'session not found on disk' })

    if (body.schedule === true) {
      try { assertInside(path.join(root, 'sessions'), dir) } catch (error) { return json(403, { error: error.message }) }
      addPending(queueFile, sessionId)
      return json(202, { ok: true, scheduled: true, sessionId })
    }

    const r = await trashSession({ root, dir, sessionId, trash, signal: request.signal })
    if (r.status === 'ok') return json(200, { ok: true, sessionId, trashed: r.trashed })
    if (r.status === 'locked') return json(409, { locked: true, error: 'DSH is still holding this session.', detail: r.error })
    if (r.status === 'forbidden') return json(403, { error: r.error })
    return json(500, { error: r.error })
  }
}
