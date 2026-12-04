import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createDeleteHandler } from '../src/route.js'
import { readPending } from '../src/queue.js'

const ID = 'session-77777777-7777-7777-7777-777777777777'

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-route-'))
  const dir = path.join(root, 'sessions', '--D-proj--', ID)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), 'x')
  const cacheDir = path.join(root, 'storages', 'session_projcache', 'sessions')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(path.join(cacheDir, `${ID}.json`), '{}')
  fs.mkdirSync(path.join(root, 'project'))
  return { root, dir }
}

const post = (body) => new Request('http://host/api/namse182878-session-delete.delete', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
})
const removingTrash = (log) => async (paths) => paths.map((p) => { log.push(p); fs.rmSync(p, { recursive: true }); return { path: p, ok: true } })

test('deletes one session folder and its cache, keeps everything else', async () => {
  const { root, dir } = fixture()
  const log = []
  const persistence = { stat: async () => ({ location: { kind: 'jsonl', path: path.join(dir, 'session.v4.jsonl.zstd') } }) }
  const res = await createDeleteHandler({ root, persistence, trash: removingTrash(log) })(post({ sessionId: ID }))
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true, sessionId: ID, trashed: 2 })
  assert.equal(log.length, 2)
  assert.ok(!fs.existsSync(path.join(root, 'sessions', '--D-proj--')), 'empty group removed')
  assert.ok(fs.existsSync(path.join(root, 'project')))
  assert.ok(fs.existsSync(path.join(root, 'storages')))
})

test('falls back to searching ~/.dsh/sessions when persistence has no location', async () => {
  const { root } = fixture()
  const res = await createDeleteHandler({ root, persistence: { stat: async () => undefined }, trash: removingTrash([]) })(post({ sessionId: ID }))
  assert.equal(res.status, 200)
})

test('refuses a persistence location outside ~/.dsh/sessions', async () => {
  const { root } = fixture()
  const evil = path.join(root, 'project', ID)
  fs.mkdirSync(evil)
  const persistence = { stat: async () => ({ location: { path: path.join(evil, 'session.v4.jsonl.zstd') } }) }
  let called = false
  const res = await createDeleteHandler({ root, persistence, trash: async () => { called = true; return [] } })(post({ sessionId: ID }))
  assert.equal(res.status, 403)
  assert.equal(called, false)
  assert.ok(fs.existsSync(evil))
})

test('reports a locked (live) session as 409', async () => {
  const { root } = fixture()
  const trash = async (paths) => paths.map((p) => ({ path: p, ok: false, error: 'in use' }))
  const res = await createDeleteHandler({ root, trash })(post({ sessionId: ID }))
  assert.equal(res.status, 409)
  assert.equal((await res.json()).locked, true)
})

test('schedule: true queues the session (once) without touching its files', async () => {
  const { root, dir } = fixture()
  const queueFile = path.join(root, 'namse-session-delete', 'pending.json')
  const handler = createDeleteHandler({ root, queueFile, trash: async () => { throw new Error('must not run') } })
  for (let i = 0; i < 2; i++) {
    const res = await handler(post({ sessionId: ID, schedule: true }))
    assert.equal(res.status, 202)
    assert.equal((await res.json()).scheduled, true)
  }
  assert.deepEqual(readPending(queueFile).map((e) => e.sessionId), [ID])
  assert.ok(fs.existsSync(dir))
})

test('validates method, body and id', async () => {
  const { root } = fixture()
  const handler = createDeleteHandler({ root, trash: async () => { throw new Error('must not run') } })
  assert.equal((await handler(new Request('http://host/x', { method: 'GET' }))).status, 405)
  assert.equal((await handler(post('not json'))).status, 400)
  assert.equal((await handler(post({ sessionId: '../../etc' }))).status, 400)
  assert.equal((await handler(post({ sessionId: 'session-88888888-8888-8888-8888-888888888888' }))).status, 404)
})
