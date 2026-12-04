// Read-only scan of DeepSeek Harness session data under <root> (normally ~/.dsh).
// Never writes. Classifies each session folder so the trash tool can decide what is safe to remove.
import fs from 'node:fs'
import path from 'node:path'

export const SESSION_ID = /^(session-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// Categories that may be moved to the Recycle Bin when the user explicitly picks them.
export const DELETABLE = new Set(['archived', 'ungrouped', 'blank', 'subagent'])
// A session touched this recently may still be open/running in DSH.
export const RECENT_MS = 10 * 60 * 1000

const norm = (p) => (typeof p === 'string' ? path.resolve(p).toLowerCase() : null)

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

function dirStats(dir) {
  let bytes = 0
  let mtime = 0
  const stack = [dir]
  while (stack.length) {
    const cur = stack.pop()
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name)
      const st = fs.lstatSync(full)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) stack.push(full)
      else { bytes += st.size; mtime = Math.max(mtime, st.mtimeMs) }
    }
  }
  return { bytes, mtime: mtime || fs.statSync(dir).mtimeMs }
}

function cacheInfo(root, id) {
  const file = path.join(root, 'storages', 'session_projcache', 'sessions', `${id}.json`)
  const json = readJson(file)
  const rows = json?.record?.rows ?? {}
  const label = rows.subagent?.val?.identity?.label
  return {
    cacheFile: fs.existsSync(file) ? file : null,
    cwd: json?.record?.identity?.cwd ?? null,
    title: typeof rows.title?.val === 'string' ? rows.title.val : null,
    subagentLabel: typeof label === 'string' ? label : null,
    blank: rows.sessionListMetadata?.val?.blank === true,
  }
}

/**
 * @param {{ root: string, now?: number, olderThanDays?: number, activeSessionId?: string|null }} opts
 */
export function scan({ root, now = Date.now(), olderThanDays, activeSessionId = null }) {
  if (olderThanDays !== undefined && !(Number.isFinite(olderThanDays) && olderThanDays >= 0)) {
    throw new TypeError('olderThanDays must be a non-negative number')
  }
  const index = readJson(path.join(root, 'storages', 'workspace.json'))
  if (!index?.tables?.workspaces) throw new Error(`Cannot read workspace index in ${root}`)

  const workspaces = Object.values(index.tables.workspaces)
  const wsPaths = new Set(workspaces.map((w) => norm(w.path)))
  const registered = new Set(workspaces.flatMap((w) => (Array.isArray(w.sessionIds) ? w.sessionIds : [])))
  const archived = new Set(Array.isArray(index.global?.archivedSessionIds) ? index.global.archivedSessionIds : [])

  const sessionsDir = path.join(root, 'sessions')
  const sessions = []
  const groups = fs.existsSync(sessionsDir) ? fs.readdirSync(sessionsDir, { withFileTypes: true }) : []
  for (const group of groups) {
    if (!group.isDirectory()) continue
    const groupDir = path.join(sessionsDir, group.name)
    for (const ent of fs.readdirSync(groupDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || !SESSION_ID.test(ent.name)) continue
      const dir = path.join(groupDir, ent.name)
      if (fs.lstatSync(dir).isSymbolicLink()) continue
      const id = ent.name
      const info = cacheInfo(root, id)
      const { bytes, mtime } = dirStats(dir)
      const inWorkspace = registered.has(id) || (info.cwd !== null && wsPaths.has(norm(info.cwd)))

      let category
      if (id === activeSessionId) category = 'protected'
      else if (archived.has(id)) category = 'archived'
      else if (info.subagentLabel) category = 'subagent'
      else if (info.blank) category = 'blank'
      else if (!inWorkspace) category = 'ungrouped'
      else category = 'in-workspace'

      let reason = null
      if (category === 'protected') reason = 'Đây là session đang chạy tool này'
      else if (category === 'in-workspace') reason = 'Còn thuộc workspace — hãy Archive trong giao diện trước'
      else if (now - mtime < RECENT_MS) reason = 'Vừa được dùng trong 10 phút qua, có thể đang mở'
      else if (olderThanDays !== undefined && now - mtime < olderThanDays * 86400000) reason = `Mới hơn ${olderThanDays} ngày`

      sessions.push({
        id,
        title: info.subagentLabel ? `[subagent] ${info.subagentLabel}` : info.title ?? '(chưa có tiêu đề)',
        category,
        deletable: DELETABLE.has(category) && reason === null,
        reason,
        cwd: info.cwd,
        dir,
        cacheFile: info.cacheFile,
        bytes,
        lastModified: new Date(mtime).toISOString(),
      })
    }
  }
  sessions.sort((a, b) => a.category.localeCompare(b.category) || b.lastModified.localeCompare(a.lastModified))

  // Project folders of removed workspaces: reported only, never deleted (same as Claude Code / Codex).
  const leftoverProjects = [...new Set(sessions.filter((s) => s.category === 'ungrouped' && s.cwd).map((s) => s.cwd))]
    .map((p) => ({ path: p, exists: fs.existsSync(p) }))

  const deletable = sessions.filter((s) => s.deletable)
  return {
    root,
    sessions,
    leftoverProjects,
    totals: {
      sessions: sessions.length,
      deletable: deletable.length,
      deletableBytes: deletable.reduce((n, s) => n + s.bytes, 0),
    },
  }
}
