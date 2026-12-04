import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createFalClient, FalError } from '../src/providers/fal.js'
import { placeholderPng } from '../src/providers/mock.js'
import { checkBudget, estimate } from '../src/cost.js'
import { imageInfo } from '../src/imageinfo.js'
import { technicalCheck } from '../src/review.js'
import { createTools } from '../src/tools.js'

const KEY = 'fal-test-key-0123456789'
const PNG = placeholderPng(108, 192, [200, 100, 50])

/** Fake fal queue + file host. `routes[endpoint] = (body) => output`. */
async function fakeFal({ routes = {}, failSubmit } = {}) {
  const requests = []
  let n = 0
  const jobs = new Map()
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null
      requests.push({ method: req.method, url: req.url, auth: req.headers.authorization ?? null, body })
      const send = (code, obj, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(obj) : obj) }
      const base = `http://127.0.0.1:${server.address().port}`
      if (req.url.startsWith('/files/')) return send(200, PNG, 'image/png')
      if (req.url.startsWith('/videos/')) return send(200, Buffer.from('fake-mp4'), 'video/mp4')
      if (req.headers.authorization !== `Key ${KEY}`) return send(401, { detail: 'bad key' })
      const m = /^\/([^/]+\/[^/]+)\/requests\/([^/]+)(\/status|\/cancel)?$/.exec(req.url)
      if (m) {
        const job = jobs.get(m[2])
        if (m[3] === '/cancel') { job.cancelled = true; return send(202, { status: 'CANCELLATION_REQUESTED' }) }
        if (m[3] === '/status') {
          job.polls++
          if (job.hang) return send(200, { status: 'IN_PROGRESS' })
          return send(200, job.polls < 2 ? { status: 'IN_QUEUE', queue_position: 0 } : { status: 'COMPLETED' })
        }
        return send(200, job.output)
      }
      if (req.method === 'POST') {
        if (failSubmit) return send(failSubmit.code, failSubmit.body)
        const endpoint = req.url.slice(1)
        const route = routes[endpoint]
        if (!route) return send(404, { detail: 'no such app' })
        const id = `r${++n}`
        const app = endpoint.split('/').slice(0, 2).join('/')
        jobs.set(id, { polls: 0, output: route(body, base), hang: body?.hang })
        return send(200, {
          request_id: id,
          status_url: `${base}/${app}/requests/${id}/status`,
          response_url: `${base}/${app}/requests/${id}`,
          cancel_url: `${base}/${app}/requests/${id}/cancel`,
          queue_position: 0,
        })
      }
      send(404, { detail: 'not found' })
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, requests, jobs, close: () => new Promise((r) => server.close(r)) }
}

const imageRoute = (body, base) => ({ images: [{ url: `${base}/files/out.png`, width: 108, height: 192 }], seed: body.seed ?? 42, has_nsfw_concepts: [false] })
const clientFor = (base) => (opts) => createFalClient({ ...opts, queueBase: base, pollMs: 1, allowInsecureDownloads: true })
const exec = () => ({ signal: new AbortController().signal, agent: { session: null }, callId: 'c1' })
const yes = (log = []) => ({ ask: async (q) => { log.push(q); return { answers: [{ id: q.questions[0].id, selected: [q.questions[0].options[0].label] }] } } })
const no = { ask: async (q) => ({ answers: [{ id: q.questions[0].id, selected: ['Huỷ'] }] }) }

const SCRIPT = `---
title: T
---
## Cảnh 1
Hình: Mai đứng dưới mưa
Nhân vật: Mai
Lời thoại:
  Mai: Xin chào.
Kiểu: ảnh

## Cảnh 2
Hình: Thành phố về đêm
Kiểu: clip
`

async function setup({ fal, userQuestions, maxCostPerVideoUsd = 5, base }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-fal-'))
  const tools = Object.fromEntries(createTools({
    projectsRoot: root, secrets: [KEY], userQuestions, maxCostPerVideoUsd,
    fal: { key: KEY, ...fal }, falClientFactory: base ? clientFor(base) : undefined,
  }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'T' }, exec())
  const dir = path.join(root, slug)
  const r = await tools.namse_film_script_read.execute({ project: slug }, exec())
  await tools.namse_film_script_write.execute({ project: slug, text: SCRIPT, baseHash: r.hash }, exec())
  return { root, slug, dir, tools }
}

const noKeyAnywhere = (dir) => {
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    const p = path.join(dir, f)
    if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p).includes(KEY), `key leaked into ${f}`)
  }
}

test('client: submit, poll, result; key only goes to the queue host', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute } })
  try {
    const c = createFalClient({ key: KEY, queueBase: srv.base, pollMs: 1, allowInsecureDownloads: true })
    const statuses = []
    const { requestId, output } = await c.run('fal-ai/flux/schnell', { prompt: 'x' }, { onStatus: (s) => statuses.push(s.status) })
    assert.equal(requestId, 'r1')
    assert.deepEqual(statuses, ['IN_QUEUE', 'COMPLETED'])
    assert.equal(srv.requests[0].url, '/fal-ai/flux/schnell')
    assert.ok(srv.requests.some((r) => r.url === '/fal-ai/flux/requests/r1/status'), 'status uses owner/app base')
    const file = await c.download(output.images[0].url)
    assert.deepEqual(imageInfo(file.data), { width: 108, height: 192, format: 'png' })
    assert.equal(srv.requests.at(-1).auth, null, 'no key sent to file host')
  } finally { await srv.close() }
})

test('client: errors are clear and never contain the key', async () => {
  const srv = await fakeFal({ failSubmit: { code: 422, body: { detail: [{ loc: ['body', 'prompt'], msg: 'field required' }] } } })
  try {
    const c = createFalClient({ key: KEY, queueBase: srv.base })
    await assert.rejects(c.run('fal-ai/flux/schnell', {}), (e) => e instanceof FalError && e.status === 422 && /prompt: field required/.test(e.message) && !e.message.includes(KEY))
    await assert.rejects(createFalClient({ key: 'wrong-key-123', queueBase: srv.base }).run('fal-ai/flux/schnell', {}), /401/)
    await assert.rejects(createFalClient({ key: '' }).run('fal-ai/flux/schnell', {}), /FAL_KEY/)
    await assert.rejects(c.submit('../../etc', {}), TypeError)
    await assert.rejects(c.download('http://example.com/x.png'), /không an toàn/)
  } finally { await srv.close() }
})

test('client: refuses to send the key to a foreign status URL', async () => {
  const fetch = async (url, init) => {
    if (init.method === 'POST') return new Response(JSON.stringify({ request_id: 'x', status_url: 'https://evil.example/s', response_url: 'https://evil.example/r' }), { status: 200 })
    throw new Error(`should not fetch ${url}`)
  }
  await assert.rejects(createFalClient({ key: KEY, fetch }).run('fal-ai/flux/schnell', { prompt: 'x' }), /URL lạ/)
})

test('client: aborting cancels the job at fal', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute } })
  try {
    const ac = new AbortController()
    const c = createFalClient({ key: KEY, queueBase: srv.base, pollMs: 5 })
    const p = c.run('fal-ai/flux/schnell', { prompt: 'x', hang: true }, { signal: ac.signal, onStatus: () => ac.abort() })
    await assert.rejects(p)
    assert.ok(srv.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/cancel')))
  } finally { await srv.close() }
})

test('cost: estimates, unknown prices, budget', () => {
  assert.deepEqual(estimate({ endpoint: 'fal-ai/flux-pro/kontext' }).usd, 0.04)
  assert.equal(estimate({ endpoint: 'fal-ai/flux/schnell', width: 1080, height: 1920 }).usd, 0.009)
  assert.equal(estimate({ endpoint: 'x/y' }).known, false)
  assert.equal(estimate({ endpoint: 'x/y', seconds: 5, prices: { 'x/y': { unit: 'second', usd: 0.2 } } }).usd, 1)
  assert.throws(() => checkBudget({ spent: 4.99, next: 0.04, limit: 5 }), (e) => e.code === 'BUDGET')
  checkBudget({ spent: 100, next: 1, limit: null })
})

test('generate_image: asks first, cancel spends nothing', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute } })
  try {
    const { slug, dir, tools } = await setup({ base: srv.base, userQuestions: no })
    const r = await tools.namse_film_generate_image.execute({ project: slug, scene: 1 }, exec())
    assert.equal(r.status, 'cancelled')
    assert.equal(srv.requests.length, 0)
    assert.ok(!fs.existsSync(path.join(dir, '.state', 'costs.json')))
  } finally { await srv.close() }
})

test('generate_image: fal result is saved with provenance, cost and license; repeats are free', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute } })
  try {
    const asked = []
    const { slug, dir, tools } = await setup({ base: srv.base, userQuestions: yes(asked) })
    const r = await tools.namse_film_generate_image.execute({ project: slug, scene: 1 }, exec())
    assert.equal(r.status, 'created')
    assert.match(asked[0].questions[0].question, /Cảnh 1.*~\$0\.009/)
    assert.equal(r.asset.model, 'fal-ai/flux/schnell'); assert.equal(r.asset.commercialUse, true)
    assert.ok(fs.existsSync(path.join(dir, r.asset.file)))
    assert.match(srv.requests[0].body.prompt, /Mai đứng dưới mưa.*9:16/)
    assert.deepEqual(srv.requests[0].body.image_size, { width: 1080, height: 1920 })
    assert.equal(r.spentUsd, 0.009)

    const again = await tools.namse_film_generate_image.execute({ project: slug, scene: 1 }, exec())
    assert.equal(again.status, 'cached'); assert.equal(again.asset.id, r.asset.id)
    const posts = () => srv.requests.filter((x) => x.method === 'POST').length
    assert.equal(posts(), 1, 'cache hit made no request')
    const regen = await tools.namse_film_generate_image.execute({ project: slug, scene: 1, regenerate: true }, exec())
    assert.notEqual(regen.asset.id, r.asset.id); assert.equal(posts(), 2)
    assert.ok(Number.isInteger(srv.requests.filter((x) => x.method === 'POST')[1].body.seed))

    const prov = fs.readFileSync(path.join(dir, 'provenance.jsonl'), 'utf8')
    assert.ok(prov.includes('"type":"generate"'))
    noKeyAnywhere(dir)
  } finally { await srv.close() }
})

test('generate_image: budget limit blocks before asking or spending', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute } })
  try {
    const asked = []
    const { slug, tools } = await setup({ base: srv.base, userQuestions: yes(asked), maxCostPerVideoUsd: 0.001 })
    await assert.rejects(tools.namse_film_generate_image.execute({ project: slug, scene: 1 }, exec()), /giới hạn/)
    assert.equal(asked.length, 0); assert.equal(srv.requests.length, 0)
  } finally { await srv.close() }
})

test('character reference flow: approve ref, then scenes use Kontext with the reference', async () => {
  const srv = await fakeFal({ routes: { 'fal-ai/flux/schnell': imageRoute, 'fal-ai/flux-pro/kontext': imageRoute } })
  try {
    const { slug, dir, tools } = await setup({ base: srv.base, userQuestions: yes() })
    fs.writeFileSync(path.join(dir, 'characters', 'Mai.md'), '# Mai\n\n## Ngoại hình cố định (dùng nguyên văn)\nShort black bob hair, round glasses, freckles.\n\n## Trang phục\n- Mặc định: yellow raincoat\n')
    const ref = await tools.namse_film_generate_image.execute({ project: slug, character: 'Mai' }, exec())
    assert.match(srv.requests[0].body.prompt, /Short black bob hair.*Outfit: yellow raincoat/)
    const rv = await tools.namse_film_review.execute({ project: slug, assetId: ref.asset.id, decision: 'approve' }, exec())
    assert.ok(fs.existsSync(path.join(dir, 'characters', 'Mai', 'ref.png')))
    assert.ok(rv.check.problems.some((p) => p.includes('độ phân giải thấp')))

    const scene = await tools.namse_film_generate_image.execute({ project: slug, scene: 1 }, exec())
    assert.equal(scene.usedReference, true)
    const last = srv.requests.filter((x) => x.method === 'POST').at(-1)
    assert.equal(last.url, '/fal-ai/flux-pro/kontext')
    assert.match(last.body.image_url, /^data:image\/png;base64,/)
    assert.equal(last.body.aspect_ratio, '9:16')
    noKeyAnywhere(dir)
    await assert.rejects(tools.namse_film_generate_image.execute({ project: slug }, exec()), TypeError)
  } finally { await srv.close() }
})

test('mock provider: whole image + clip + review path at $0', async () => {
  const asked = []
  const { slug, dir, tools } = await setup({ userQuestions: yes(asked) })
  const img = await tools.namse_film_generate_image.execute({ project: slug, scene: 2, provider: 'mock' }, exec())
  assert.equal(img.asset.mock, true); assert.equal(img.asset.commercialUse, false)
  assert.equal(asked.length, 0, 'mock never asks to spend')
  await assert.rejects(tools.namse_film_generate_clip.execute({ project: slug, scene: 2, provider: 'mock' }, exec()), /chưa có ảnh được duyệt/)
  const rv = await tools.namse_film_review.execute({ project: slug, assetId: img.asset.id }, exec())
  assert.equal(rv.status, 'approved'); assert.deepEqual(rv.check.problems, [])
  const clip = await tools.namse_film_generate_clip.execute({ project: slug, scene: 2, provider: 'mock' }, exec())
  assert.equal(clip.asset.still, true)
  assert.equal(technicalCheck(path.join(dir, clip.asset.file), clip.asset).ok, true)
  const list = await tools.namse_film_assets.execute({ project: slug }, exec())
  assert.equal(list.spentUsd, 0); assert.equal(list.assets.length, 2)
})

test('generate_clip with fal: needs a configured model and known price', async () => {
  const videoRoute = (_b, base) => ({ video: { url: `${base}/videos/v.mp4`, content_type: 'video/mp4' } })
  const srv = await fakeFal({ routes: { 'acme/i2v': videoRoute } })
  try {
    const { slug, tools } = await setup({ base: srv.base, userQuestions: yes() })
    const img = await tools.namse_film_generate_image.execute({ project: slug, scene: 2, provider: 'mock' }, exec())
    await tools.namse_film_review.execute({ project: slug, assetId: img.asset.id, decision: 'approve' }, exec())
    await assert.rejects(tools.namse_film_generate_clip.execute({ project: slug, scene: 2 }, exec()), /fal\.models\.video/)

    const priced = await setup({ base: srv.base, userQuestions: yes(), fal: { models: { video: 'acme/i2v' }, prices: { 'acme/i2v': { unit: 'second', usd: 0.1 } }, videoParams: { duration: '5' } } })
    const img2 = await priced.tools.namse_film_generate_image.execute({ project: priced.slug, scene: 2, provider: 'mock' }, exec())
    await priced.tools.namse_film_review.execute({ project: priced.slug, assetId: img2.asset.id, decision: 'approve' }, exec())
    const clip = await priced.tools.namse_film_generate_clip.execute({ project: priced.slug, scene: 2 }, exec())
    assert.equal(clip.status, 'created'); assert.equal(clip.costUsd, 0.5)
    assert.match(clip.asset.file, /\.mp4$/)
    assert.equal(clip.asset.commercialUse, null, 'unknown license stays unknown')
    const post = srv.requests.filter((x) => x.method === 'POST').at(-1)
    assert.equal(post.body.duration, '5'); assert.match(post.body.image_url, /^data:image\/png;base64,/)
  } finally { await srv.close() }
})
