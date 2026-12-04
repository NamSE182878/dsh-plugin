// Host route behind the "Delete session" menu item: move ONE session (folder + cache file)
// to the Windows Recycle Bin. Never touches workspace.json or project folders.
import fs from 'node:fs'
import path from 'node:path'
import { SESSION_ID } from './scan.js'
import { assertInside, moveToRecycleBin } from './trash.js'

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
 * @param {{ root: string, persistence?: any, trash?: typeof moveToRecycleBin }} deps
 * @returns {(request: Request) => Promise<Response>}
 */
export function createDeleteHandler({ root, persistence, trash = moveToRecycleBin }) {
  return async (request) => {
    if (request.method !== 'POST') return json(405, { error: 'POST only' })
    let body
    try { body = await request.json() } catch { return json(400, { error: 'invalid JSON body' }) }
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return json(400, { error: 'invalid sessionId' })

    const dir = await locateSession({ root, persistence, sessionId, signal: request.signal })
    if (dir === null) return json(404, { error: 'session not found on disk' })

    const sessionsDir = path.join(root, 'sessions')
    const cacheFile = path.join(root, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`)
    let targets
    try {
      targets = [assertInside(sessionsDir, dir)]
      if (fs.existsSync(cacheFile)) targets.push(assertInside(path.dirname(cacheFile), cacheFile))
    } catch (error) {
      return json(403, { error: error.message })
    }

    let results
    try { results = await trash(targets, { signal: request.signal }) } catch (error) {
      return json(500, { error: `Recycle Bin move failed: ${error.message}` })
    }
    const failed = results.filter((r) => !r.ok)
    if (failed.length && results[0] && !results[0].ok) {
      // The session folder itself could not move: usually a live session holding its write lock.
      return json(409, { error: 'Session is in use (open or running). Close it and try again.', detail: failed.map((f) => f.error) })
    }
    const group = path.dirname(dir)
    try { if (fs.readdirSync(group).length === 0) fs.rmdirSync(group) } catch { /* keep */ }
    return json(200, { ok: true, sessionId, trashed: results.filter((r) => r.ok).length })
  }
}
