import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTools } from './src/tools.js'
import { createDeleteHandler, DELETE_PATH } from './src/route.js'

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

export function apply(ctx, config = {}) {
  const skill = loadSkill()
  const root = config.root ?? path.join(os.homedir(), '.dsh')
  for (const tool of createTools({ root, userQuestions: ctx.userQuestions })) ctx.tools.register(tool)
  ctx.skills.register(skill)
  // Route used by the "Delete session" menu item in client.js.
  // Persistence is looked up per request so a late-starting service is still used.
  const persistence = { stat: (...args) => ctx.get('sessionPersistence')?.stat(...args) }
  ctx.effect(() => ctx.connection.fetch.register({
    path: DELETE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: createDeleteHandler({ root, persistence }),
  }), 'dsh-session-delete: delete route')
}
