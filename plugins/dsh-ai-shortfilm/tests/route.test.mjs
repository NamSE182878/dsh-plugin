import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createGenerator } from '../src/generate.js'
import { createFalClient } from '../src/providers/fal.js'
import { placeholderPng } from '../src/providers/mock.js'
import { createRenderer } from '../src/render.js'
import { createRoutes, routePath } from '../src/route.js'
import { createTools } from '../src/tools.js'
import * as plugin from '../index.js'

const KEY = 'fal-route-key-0123456789'
const exec = () => ({ signal: new AbortController().signal, agent: null, callId: 'c' })
const fakeRun = async (args, opts) => { fs.writeFileSync(path.join(opts.cwd, args.at(-1)), 'fake'); return {} }
const fakeProbe = async () => ({ duration: 1, hasAudio: false, hasVideo: true })
const SCRIPT = '---\ntitle: T\n---\n## Cảnh 1\nHình: Mưa đêm\nLời thoại:\n  Mai: Xin chào.\nKiểu: ảnh\n'

async function fakeFal() {
  const posts = []
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`
    const send = (o, type = 'application/json') => { res.writeHead(200, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(o) : o) }
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      if (req.url === '/img.png') return send(placeholderPng(9, 16, [9, 9, 9]), 'image/png')
      if (req.method === 'POST') { posts.push(JSON.parse(raw)); return send({ request_id: 'r', status_url: `${base}/fal-ai/flux/requests/r/status`, response_url: `${base}/fal-ai/flux/requests/r` }) }
      if (req.url.endsWith('/status')) return send({ status: 'COMPLETED' })
      return send({ images: [{ url: `${base}/img.png` }], seed: 1 })
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${server.address().port}`, posts, close: () => new Promise((r) => server.close(r)) }
}

async function setup(falBase) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-route-'))
  const tools = Object.fromEntries(createTools({ projectsRoot: root }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'T' }, exec())
  const r = await tools.namse_film_script_read.execute({ project: slug }, exec())
  await tools.namse_film_script_write.execute({ project: slug, text: SCRIPT, baseHash: r.hash }, exec())
  const generator = createGenerator({
    projectsRoot: root, secrets: [KEY], fal: { key: KEY },
    falClientFactory: (o) => createFalClient({ ...o, queueBase: falBase ?? 'http://127.0.0.1:9', pollMs: 1, allowInsecureDownloads: true }),
  })
  const renderer = createRenderer({ projectsRoot: root, run: fakeRun, probe: fakeProbe })
  const routes = Object.fromEntries(createRoutes({ projectsRoot: root, secrets: [KEY], generator, renderer }).map((x) => [x.path, x]))
  const get = (name, query = '', headers = {}) => routes[routePath(name)].fetch(new Request(`http://dsh${routePath(name)}${query}`, { headers }))
  const post = (name, body) => routes[routePath(name)].fetch(new Request(`http://dsh${routePath(name)}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
  return { root, slug, dir: path.join(root, slug), routes, get, post }
}

test('routes: registered paths and methods', async () => {
  const { routes } = await setup()
  assert.deepEqual(Object.values(routes).map((r) => [r.path, r.methods.join(',')]), [
    ['/api/namse182878-ai-shortfilm.ui', 'GET,HEAD'],
    ['/api/namse182878-ai-shortfilm.state', 'GET'],
    ['/api/namse182878-ai-shortfilm.file', 'GET,HEAD'],
    ['/api/namse182878-ai-shortfilm.script', 'POST'],
    ['/api/namse182878-ai-shortfilm.generate', 'POST'],
    ['/api/namse182878-ai-shortfilm.review', 'POST'],
    ['/api/namse182878-ai-shortfilm.assemble', 'POST'],
    ['/api/namse182878-ai-shortfilm.compliance', 'POST'],
  ])
})

test('ui page is served with a strict CSP and calls only its sibling routes', async () => {
  const { get } = await setup()
  const res = await get('ui')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/html/)
  assert.match(res.headers.get('content-security-policy'), /connect-src 'self'/)
  const html = await res.text()
  assert.match(html, /const P = 'namse182878-ai-shortfilm'/)
  assert.ok(!/https?:\/\//.test(html.replace(/xmlns="[^"]*"/g, '')), 'no external URLs in the page')
  // Regression: "busy" must not lock the confirm dialog's buttons, or the user cannot answer it.
  assert.ok(!/querySelectorAll\('button'\)/.test(html))
  assert.match(html, /querySelectorAll\('header button, main button'\)/)
})

test('state lists projects, then one project with shots and assets', async () => {
  const { get, slug } = await setup()
  const list = await (await get('state')).json()
  assert.deepEqual(list.projects.map((p) => p.slug), [slug])
  const s = await (await get('state', `?project=${slug}`)).json()
  assert.equal(s.shots.length, 1); assert.equal(s.script.hash.length, 16); assert.deepEqual(s.assets, [])
  assert.equal((await get('state', '?project=../x')).status, 400)
  assert.equal((await get('state', '?project=nope')).status, 404)
})

test('script saved from the page is a human edit; stale saves get 409', async () => {
  const { get, post, slug, dir } = await setup()
  const s = await (await get('state', `?project=${slug}`)).json()
  const ok = await post('script', { project: slug, text: `${SCRIPT}\n## Cảnh 2\nHình: Sáng\n`, baseHash: s.script.hash })
  assert.equal(ok.status, 200)
  const last = fs.readFileSync(path.join(dir, 'provenance.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).at(-1)
  assert.equal(last.type, 'script-write'); assert.equal(last.author, 'human')
  const stale = await post('script', { project: slug, text: 'x', baseHash: s.script.hash })
  assert.equal(stale.status, 409); assert.ok((await stale.json()).currentHash)
  assert.equal((await post('script', { project: slug })).status, 400)
})

test('generate: mock works; fal needs the page to confirm the estimate first', async () => {
  const fal = await fakeFal()
  try {
    const { post, slug } = await setup(fal.base)
    const mock = await post('generate', { project: slug, kind: 'image', scene: 1 })
    assert.equal(mock.status, 200); assert.equal((await mock.json()).asset.mock, true)

    const ask = await post('generate', { project: slug, kind: 'image', scene: 1, provider: 'fal' })
    assert.equal(ask.status, 402)
    const est = (await ask.json()).estimate
    assert.equal(est.usd, 0.009); assert.equal(fal.posts.length, 0, 'nothing sent before confirmation')

    const tooLow = await post('generate', { project: slug, kind: 'image', scene: 1, provider: 'fal', approvedUsd: 0.001 })
    assert.equal(tooLow.status, 402); assert.equal(fal.posts.length, 0)

    const done = await post('generate', { project: slug, kind: 'image', scene: 1, provider: 'fal', approvedUsd: est.usd })
    assert.equal(done.status, 200)
    assert.equal((await done.json()).asset.model, 'fal-ai/flux/schnell')
    assert.equal(fal.posts.length, 1)
    assert.equal((await post('generate', { project: slug, kind: 'video', scene: 1 })).status, 400)
    assert.equal((await post('generate', { project: slug, kind: 'image', scene: 9 })).status, 404)
  } finally { await fal.close() }
})

test('review, file serving with ranges, and path safety', async () => {
  const { get, post, slug } = await setup()
  const { asset } = await (await post('generate', { project: slug, kind: 'image', scene: 1 })).json()
  assert.equal((await post('review', { project: slug, assetId: asset.id, decision: 'nope' })).status, 400)
  const rv = await post('review', { project: slug, assetId: asset.id, decision: 'approve' })
  assert.equal(rv.status, 200); assert.equal((await rv.json()).status, 'approved')
  assert.equal((await post('review', { project: slug, assetId: 'image-00000000', decision: 'approve' })).status, 404)

  const q = (p) => `?project=${slug}&path=${encodeURIComponent(p)}`
  const full = await get('file', q(asset.file))
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'image/png')
  const size = Number(full.headers.get('content-length'))
  assert.equal((await full.arrayBuffer()).byteLength, size)
  const part = await get('file', q(asset.file), { range: 'bytes=0-7' })
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), `bytes 0-7/${size}`)
  assert.equal(Buffer.from(await part.arrayBuffer()).readUInt32BE(0), 0x89504e47)
  assert.equal((await get('file', q(asset.file), { range: `bytes=${size + 5}-` })).status, 416)

  for (const bad of ['../project.json', 'project.json', 'shots/../../x', '/etc/passwd', 'provenance.jsonl', 'C:\\Windows\\win.ini']) {
    assert.equal((await get('file', q(bad))).status, 400, bad)
  }
  assert.equal((await get('file', q('shots/scene-01/missing.png'))).status, 404)
})

test('assemble and compliance from the page', async () => {
  const { post, slug } = await setup()
  const a = await post('assemble', { project: slug })
  assert.equal(a.status, 422, 'final cut refused while images are missing')
  assert.match((await a.json()).error, /Cảnh 1/)
  const d = await post('assemble', { project: slug, draft: true })
  assert.equal(d.status, 200); assert.equal((await d.json()).draft, true)
  const c = await post('compliance', { project: slug })
  assert.equal(c.status, 200)
  const body = await c.json()
  assert.equal(body.ok, false); assert.ok(body.blockers.some((b) => b.includes('bản nháp')))
})

test('plugin registers all routes through ctx.effect', () => {
  const routes = []
  plugin.apply({
    tools: { register: () => {} }, skills: { register: () => {} }, userQuestions: {},
    connection: { fetch: { register: (r) => { routes.push(r.path); return () => {} } } },
    effect: (fn) => fn(),
  }, { projectsRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'x-')) })
  assert.equal(routes.length, 8)
  assert.ok(routes.every((p) => p.startsWith('/api/namse182878-ai-shortfilm.')))
})

test('client: menu item opens an overlay with the Storyboard iframe', async () => {
  let registration
  globalThis.window = { __ModuleLoader__: { load: (r) => { registration = r } }, addEventListener() {}, removeEventListener() {} }
  await import(`${pathToFileURL(path.resolve('client.js')).href}?t=${Math.random()}`)
  assert.equal(registration.id, '@namse182878/dsh-ai-shortfilm')
  let openState = false
  const created = []
  const React = {
    createElement: (type, props, ...kids) => { created.push({ type, props }); return { type, props, kids } },
    useSyncExternalStore: (_s, get) => (openState = get()),
    useEffect: () => {},
  }
  const p = registration.factory((spec) => { if (spec === 'react') return React; throw new Error(spec) })
  assert.deepEqual(p.inject, ['contextMenus', 'slots', 'locale'])
  const menus = []; const overlays = []
  p.apply({
    effect: (fn) => fn(),
    locale: { register: () => () => {}, bind: () => (k) => k },
    contextMenus: { register: (c) => { menus.push(c); return () => {} } },
    slots: { inject: (_n, fn) => fn(), register: (meta, comp) => { overlays.push([meta, comp]); return () => {} } },
  })
  assert.equal(menus[0].target, 'session')
  const Comp = overlays[0][1]
  assert.equal(Comp(), null, 'closed by default')
  menus[0].resolve({})[0].run()
  Comp()
  assert.equal(openState, true)
  const iframe = created.find((c) => c.type === 'iframe')
  assert.equal(iframe.props.src, 'api/namse182878-ai-shortfilm.ui')
})
