// HTTP routes behind the Storyboard page (ui/storyboard.html), registered with ctx.connection.fetch.
// The page lives at api/<PREFIX>.ui, so it calls its siblings with relative URLs ("<PREFIX>.state" ...).
// Everything here works on the same files as the agent tools; edits from the page count as human edits.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAssets } from './assets.js'
import { checkCompliance } from './compliance.js'
import { listProjects, openProject } from './project.js'
import { createProvenance } from './provenance.js'
import { DECISIONS, reviewAsset } from './review.js'
import { readScript, writeScript } from './script.js'
import { parseScript } from './shotlist.js'
import { createLedger } from './cost.js'

export const PREFIX = 'namse182878-ai-shortfilm'
export const routePath = (name) => `/api/${PREFIX}.${name}`
const UI_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'storyboard.html')

const MEDIA = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' }
const MEDIA_DIRS = ['shots', 'audio', 'out', 'characters']
const MAX_BODY = 2 * 1024 * 1024

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
const fail = (status, error, extra = {}) => json(status, { error, ...extra })

async function readJson(request) {
  const raw = await request.text()
  if (raw.length > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 })
  try { return JSON.parse(raw || '{}') } catch { throw Object.assign(new Error('invalid JSON body'), { status: 400 }) }
}

/** Map thrown errors to HTTP answers the page can show. */
function errorResponse(err) {
  if (err?.status) return fail(err.status, err.message)
  if (err instanceof TypeError) return fail(400, err.message)
  if (err?.code === 'CONFLICT') return fail(409, err.message, { currentHash: err.currentHash })
  if (['BUDGET', 'COMPLIANCE', 'INCOMPLETE'].includes(err?.code)) return fail(422, err.message)
  if (err?.code === 'NO_FFMPEG') return fail(503, err.message)
  if (/not found|Không tìm thấy|Không có Cảnh/i.test(err?.message ?? '')) return fail(404, err.message)
  return fail(500, err?.message ?? String(err))
}

/** Serve a project file with HTTP Range support (needed for seeking in <video>). */
export function serveFile(file, request) {
  const ext = path.extname(file).slice(1).toLowerCase()
  const type = MEDIA[ext] ?? (ext === 'ass' ? 'text/plain; charset=utf-8' : null)
  if (!type) return fail(415, 'file type not served')
  const size = fs.statSync(file).size
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' }
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
    const body = request.method === 'HEAD' ? null : readRange(file, start, end)
    return new Response(body, { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) } })
  }
  return new Response(request.method === 'HEAD' ? null : fs.readFileSync(file), { status: 200, headers: { ...headers, 'content-length': String(size) } })
}

function readRange(file, start, end) {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(end - start + 1)
    fs.readSync(fd, buf, 0, buf.length, start)
    return buf
  } finally { fs.closeSync(fd) }
}

/** A file inside one of the project's media folders, or a TypeError. */
export function mediaPath(projectDir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) throw new TypeError('path required')
  const parts = rel.split(/[\\/]+/)
  if (!MEDIA_DIRS.includes(parts[0]) || parts.some((p) => p === '..' || p === '' || p === '.')) throw new TypeError('path not allowed')
  const full = path.resolve(projectDir, ...parts)
  const relCheck = path.relative(path.resolve(projectDir), full)
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) throw new TypeError('path not allowed')
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw Object.assign(new Error('file not found'), { status: 404 })
  return full
}

/**
 * @param {{ projectsRoot: string, secrets?: string[], now?: () => Date, generator: any, renderer: any,
 *           blockedTerms?: string[], uiFile?: string }} deps
 * @returns {{ path: string, methods: string[], requestBody?: string, fetch: (r: Request) => Promise<Response> }[]}
 */
export function createRoutes({ projectsRoot, secrets = [], now = () => new Date(), generator, renderer, blockedTerms = [], uiFile = UI_FILE }) {
  const ctxFor = (slug) => {
    const project = openProject(projectsRoot, slug)
    return { project, provenance: createProvenance(project.dir, { secrets, now }), assets: createAssets(project.dir, { now }) }
  }
  const pageExec = (request) => ({ signal: request.signal, agent: null, callId: null })
  const guard = (handler) => async (request) => {
    try { return await handler(request) } catch (err) { return errorResponse(err) }
  }
  const post = (name, handler) => ({ path: routePath(name), methods: ['POST'], requestBody: 'buffered', fetch: guard(async (request) => {
    if (request.method !== 'POST') return fail(405, 'POST only')
    return handler(await readJson(request), request)
  }) })

  const state = guard(async (request) => {
    const slug = new URL(request.url).searchParams.get('project')
    if (!slug) return json(200, { projects: listProjects(projectsRoot).map(({ slug: s, title, createdAt }) => ({ slug: s, title, createdAt })) })
    const { project, provenance, assets } = ctxFor(slug)
    const script = readScript(project.dir, provenance)
    const parsed = parseScript(script.text)
    const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(project.dir, 'out', f), 'utf8')) } catch { return null } }
    return json(200, {
      project: { slug: project.slug, title: project.title },
      script: { text: script.text, hash: script.hash, humanEdit: Boolean(script.humanEdit) },
      shots: parsed.shots, errors: parsed.errors,
      assets: assets.list(),
      spentUsd: createLedger(project.dir).spent(),
      manifest: read('manifest.json'),
      compliance: read('compliance.json'),
    })
  })

  const file = guard(async (request) => {
    if (!['GET', 'HEAD'].includes(request.method)) return fail(405, 'GET only')
    const q = new URL(request.url).searchParams
    const { project } = ctxFor(q.get('project'))
    return serveFile(mediaPath(project.dir, q.get('path')), request)
  })

  const ui = guard(async (request) => {
    if (!['GET', 'HEAD'].includes(request.method)) return fail(405, 'GET only')
    return new Response(request.method === 'HEAD' ? null : fs.readFileSync(uiFile, 'utf8'), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        // Page talks only to its own routes.
        'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'",
      },
    })
  })

  return [
    { path: routePath('ui'), methods: ['GET', 'HEAD'], fetch: ui },
    { path: routePath('state'), methods: ['GET'], fetch: state },
    { path: routePath('file'), methods: ['GET', 'HEAD'], fetch: file },
    post('script', async (body) => {
      const { project, provenance } = ctxFor(body.project)
      // Text typed on the Storyboard page is the user's own writing.
      const r = writeScript(project.dir, provenance, { text: body.text, baseHash: body.baseHash, author: 'human', note: 'Storyboard' })
      return json(200, { hash: r.hash, changed: r.changed })
    }),
    post('generate', async (body, request) => {
      const kind = body.kind === 'clip' ? 'clip' : body.kind === 'image' ? 'image' : null
      if (!kind) return fail(400, 'kind must be image or clip')
      const approvedUsd = typeof body.approvedUsd === 'number' && body.approvedUsd >= 0 ? body.approvedUsd : null
      const args = { project: body.project, scene: body.scene, character: body.character, provider: body.provider ?? 'mock', prompt: body.prompt || undefined, regenerate: Boolean(body.regenerate) }
      for (const k of Object.keys(args)) if (args[k] === undefined) delete args[k]
      const r = kind === 'image'
        ? await generator.generateImage(args, pageExec(request), { approvedUsd })
        : await generator.generateClip(args, pageExec(request), { approvedUsd })
      return json(r.status === 'needs-confirmation' ? 402 : 200, r)
    }),
    post('review', async (body, request) => {
      if (!DECISIONS[body.decision]) return fail(400, `decision must be ${Object.keys(DECISIONS).join(' | ')}`)
      const { project, provenance, assets } = ctxFor(body.project)
      const asset = assets.get(body.assetId)
      if (!asset) return fail(404, 'asset not found')
      const r = await reviewAsset({ assets, provenance, projectDir: project.dir, asset, decision: body.decision, note: body.note, exec: pageExec(request) })
      return json(200, r)
    }),
    post('assemble', async (body, request) => json(200, await renderer.assemble({ project: body.project, draft: Boolean(body.draft) }, pageExec(request)))),
    post('compliance', async (body) => json(200, checkCompliance({ projectsRoot, project: body.project, blockedTerms, secrets, now }))),
  ]
}
