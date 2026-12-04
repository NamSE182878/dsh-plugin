import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTools } from './src/tools.js'
import { createGenerator } from './src/generate.js'
import { createRenderer } from './src/render.js'
import { createRoutes } from './src/route.js'

export const name = 'namse182878-ai-shortfilm'
export const inject = ['tools', 'userQuestions', 'skills', 'connection']

const skillsRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills')
const SKILL_DOC = /^---\r?\nname: ([a-z0-9-]+)\r?\ndescription: ([^\r\n]+)\r?\n---\r?\n([\s\S]+)$/

/** Every skills/<name>/SKILL.md, in name order. A malformed one is an error, not silently skipped. */
export function loadSkills(dir = skillsRoot) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort()
    .map((folder) => {
      const skillDir = path.join(dir, folder)
      const file = path.join(skillDir, 'SKILL.md')
      const match = SKILL_DOC.exec(fs.readFileSync(file, 'utf8'))
      if (!match) throw new Error(`Invalid skill document: ${file}`)
      if (match[1] !== folder) throw new Error(`Skill name "${match[1]}" must match its folder "${folder}"`)
      return {
        name: match[1], description: match[2].trim(), content: match[3].trim(),
        source: 'runtime', provider: name, path: file,
        resourceBase: { kind: 'directory', path: skillDir },
      }
    })
}

/** Plugin settings with defaults. The fal key is read here and only kept in memory. */
export function resolveConfig(config = {}, env = process.env) {
  const falKey = config.fal?.apiKey || env.FAL_KEY || ''
  const limit = config.maxCostPerVideoUsd
  return {
    projectsRoot: config.projectsRoot || path.join(os.homedir(), 'ShortFilms'),
    falKey,
    secrets: [falKey].filter(Boolean),
    ffmpegPath: config.ffmpegPath || 'ffmpeg',
    blockedTerms: Array.isArray(config.blockedTerms) ? config.blockedTerms.filter((t) => typeof t === 'string') : [],
    maxCostPerVideoUsd: limit === null ? null : (Number.isFinite(limit) && limit >= 0 ? limit : 5),
    fal: {
      key: falKey,
      models: config.fal?.models ?? {},
      prices: config.fal?.prices ?? {},
      licenses: config.fal?.licenses ?? {},
      videoSeconds: config.fal?.videoSeconds,
      videoParams: config.fal?.videoParams,
    },
  }
}

export function apply(ctx, config = {}) {
  const s = resolveConfig(config)
  const tools = createTools({ projectsRoot: s.projectsRoot, secrets: s.secrets, userQuestions: ctx.userQuestions, fal: s.fal, maxCostPerVideoUsd: s.maxCostPerVideoUsd, ffmpeg: { path: s.ffmpegPath }, blockedTerms: s.blockedTerms })
  for (const tool of tools) ctx.tools.register(tool)
  // Routes behind the Storyboard page (client.js opens it in an overlay).
  const generator = createGenerator({ projectsRoot: s.projectsRoot, secrets: s.secrets, fal: s.fal, maxCostPerVideoUsd: s.maxCostPerVideoUsd })
  const renderer = createRenderer({ projectsRoot: s.projectsRoot, secrets: s.secrets, ffmpegPath: s.ffmpegPath })
  for (const route of createRoutes({ projectsRoot: s.projectsRoot, secrets: s.secrets, generator, renderer, blockedTerms: s.blockedTerms })) {
    ctx.effect?.(() => ctx.connection.fetch.register(route), `dsh-ai-shortfilm: route ${route.path}`)
  }
  for (const skill of loadSkills()) ctx.skills.register(skill)
}
