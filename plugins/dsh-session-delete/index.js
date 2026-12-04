import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTools } from './src/tools.js'
import { createDeleteHandler, DELETE_PATH, locateSession, trashSession } from './src/route.js'
import { processPending } from './src/queue.js'

export const name = 'namse182878-session-delete'
export const inject = ['tools', 'userQuestions', 'skills', 'connection']

const skillDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'namse-session-cleanup')

export function loadSkill() {
  const file = path.join(skillDir, 'SKILL.md')
  const raw = fs.readFileSync(file, 'utf8')
  const match = /^---\r?\nname: ([a-z0-9-]+)\r?\ndescription: ([^\r\n]+)\r?\n---\r?\n([\s\S]+)$/.exec(raw)
  if (!match) throw new Error(`Invalid skill document: ${file}`)
  return {
    name: match[1], description: match[2].trim(), content: match[3].trim(),
    source: 'runtime', provider: name, path: file,
    resourceBase: { kind: 'directory', path: skillDir },
  }
}

/** Where sessions DSH was still holding wait for the next start. */
export const queueFileFor = (root) => path.join(root, 'namse-session-delete', 'pending.json')

/** Move queued sessions to the Recycle Bin. Runs once when the plugin starts with DSH. */
export function processQueueAtStartup({ root, trash, log = console }) {
  return processPending({
    root,
    file: queueFileFor(root),
    // Directory search only: asking the persistence service could make DSH open the session.
    locate: (sessionId) => locateSession({ root, sessionId }),
    trashOne: (sessionId, dir) => trashSession({ root, dir, sessionId, trash }),
  }).then((results) => {
    for (const r of results) {
      if (r.outcome === 'kept') log.warn?.(`dsh-session-delete: ${r.sessionId} still in use, will retry next start (${r.error})`)
    }
    return results
  }).catch((error) => { log.warn?.(`dsh-session-delete: pending queue failed: ${error.message}`); return [] })
}

export function apply(ctx, config = {}) {
  const skill = loadSkill()
  const root = config.root ?? path.join(os.homedir(), '.dsh')
  const queueFile = queueFileFor(root)
  for (const tool of createTools({ root, userQuestions: ctx.userQuestions })) ctx.tools.register(tool)
  ctx.skills.register(skill)
  // Sessions the user deleted while DSH held them: they were archived, so nothing reopens them.
  processQueueAtStartup({ root, trash: config.trash })
  // Route used by the "Delete session" menu item in client.js.
  // Persistence is looked up per request so a late-starting service is still used.
  const persistence = { stat: (...args) => ctx.get('sessionPersistence')?.stat(...args) }
  ctx.effect(() => ctx.connection.fetch.register({
    path: DELETE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: createDeleteHandler({ root, queueFile, persistence, trash: config.trash }),
  }), 'dsh-session-delete: delete route')
}
