import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scan } from '../src/scan.js'
import { createTools } from '../src/tools.js'
import { assertInside } from '../src/trash.js'
import * as plugin from '../index.js'

const OLD = new Date('2026-01-01T00:00:00Z')
const NOW = Date.parse('2026-12-04T00:00:00Z')
const ids = {
  live: 'session-11111111-1111-1111-1111-111111111111',
  archived: 'session-22222222-2222-2222-2222-222222222222',
  ungrouped: 'session-33333333-3333-3333-3333-333333333333',
  blank: 'session-44444444-4444-4444-4444-444444444444',
  sub: '55555555-5555-5555-5555-555555555555',
  recent: 'session-66666666-6666-6666-6666-666666666666',
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-session-delete-'))
  const ws = path.join(root, 'proj-live')
  const gone = path.join(root, 'proj-gone')
  fs.mkdirSync(ws); fs.mkdirSync(gone)
  fs.mkdirSync(path.join(root, 'storages', 'session_projcache', 'sessions'), { recursive: true })
  fs.writeFileSync(path.join(root, 'storages', 'workspace.json'), JSON.stringify({
    global: { archivedSessionIds: [ids.archived] },
    tables: { workspaces: { a: { path: ws, sessionIds: [ids.live, ids.archived, ids.recent] } } },
  }))
  const make = (group, id, cwd, rows = {}, mtime = OLD) => {
    const dir = path.join(root, 'sessions', group, id)
    fs.mkdirSync(dir, { recursive: true })
    const f = path.join(dir, 'session.v4.jsonl.zstd')
    fs.writeFileSync(f, 'x'.repeat(100))
    fs.utimesSync(f, mtime, mtime)
    fs.writeFileSync(path.join(root, 'storages', 'session_projcache', 'sessions', `${id}.json`),
      JSON.stringify({ record: { identity: { cwd }, rows: { title: { val: `t-${id.slice(-4)}` }, subagent: { val: {} }, ...rows } } }))
  }
  make('--live--', ids.live, ws)
  make('--live--', ids.archived, ws)
  make('--live--', ids.sub, ws, { subagent: { val: { identity: { label: 'helper' } } } })
  make('--live--', ids.recent, ws, { sessionListMetadata: { val: { blank: true } } }, new Date(NOW - 60000))
  make('--gone--', ids.ungrouped, gone)
  make('--live--', ids.blank, ws, { sessionListMetadata: { val: { blank: true } } })
  fs.mkdirSync(path.join(root, 'sessions', '--live--', 'not-a-session'))
  return root
}

const exec = (extra = {}) => ({ signal: new AbortController().signal, agent: { session: null }, callId: 'c1', ...extra })

test('scan classifies sessions', () => {
  const root = fixture()
  const r = scan({ root, now: NOW })
  const cat = Object.fromEntries(r.sessions.map((s) => [s.id, s]))
  assert.equal(cat[ids.live].category, 'in-workspace'); assert.equal(cat[ids.live].deletable, false)
  assert.equal(cat[ids.archived].category, 'archived'); assert.equal(cat[ids.archived].deletable, true)
  assert.equal(cat[ids.ungrouped].category, 'ungrouped'); assert.equal(cat[ids.ungrouped].deletable, true)
  assert.equal(cat[ids.blank].category, 'blank'); assert.equal(cat[ids.blank].deletable, true)
  assert.equal(cat[ids.sub].category, 'subagent'); assert.equal(cat[ids.sub].title, '[subagent] helper')
  assert.equal(cat[ids.recent].deletable, false, 'recently modified is protected')
  assert.equal(r.sessions.length, 6, 'non-session folders ignored')
  assert.deepEqual(r.leftoverProjects, [{ path: path.join(root, 'proj-gone'), exists: true }])
  assert.equal(r.totals.deletable, 4)
})

test('scan respects olderThanDays and active session', () => {
  const root = fixture()
  const r = scan({ root, now: NOW, olderThanDays: 400, activeSessionId: ids.archived })
  assert.equal(r.totals.deletable, 0)
  assert.equal(r.sessions.find((s) => s.id === ids.archived).category, 'protected')
  assert.throws(() => scan({ root, olderThanDays: -1 }))
})

test('trash moves only confirmed deletable sessions and never project folders', async () => {
  const root = fixture()
  const trashed = []
  const fakeTrash = async (paths) => paths.map((p) => { trashed.push(p); fs.rmSync(p, { recursive: true }); return { path: p, ok: true } })
  let asked = null
  const userQuestions = { ask: async (q) => { asked = q; return { answers: [{ id: 'confirm', selected: ['Chuyển vào Recycle Bin'] }] } } }
  const [, trashTool] = createTools({ root, userQuestions, trash: fakeTrash, now: () => NOW })
  const out = await trashTool.execute({ sessionIds: [ids.ungrouped, ids.live, '99999999-9999-9999-9999-999999999999'] }, exec())
  assert.equal(out.status, 'done')
  assert.ok(asked.questions[0].detail.includes('t-3333'))
  assert.deepEqual(out.results.map((r) => [r.id, r.ok]).sort(), [
    ['99999999-9999-9999-9999-999999999999', false], [ids.live, false], [ids.ungrouped, true],
  ].sort())
  assert.equal(trashed.length, 2, 'session folder + cache file')
  assert.ok(!fs.existsSync(path.join(root, 'sessions', '--gone--')), 'empty group folder removed')
  assert.ok(fs.existsSync(path.join(root, 'proj-gone')), 'project folder untouched')
  assert.ok(fs.existsSync(path.join(root, 'sessions', '--live--', ids.live)))
})

test('trash does nothing when the user cancels', async () => {
  const root = fixture()
  let called = false
  const userQuestions = { ask: async () => ({ answers: [{ id: 'confirm', selected: ['Huỷ'] }] }) }
  const [, trashTool] = createTools({ root, userQuestions, trash: async () => { called = true; return [] }, now: () => NOW })
  const out = await trashTool.execute({ sessionIds: [ids.archived] }, exec())
  assert.equal(out.status, 'cancelled'); assert.equal(called, false)
})

test('trash validates input and requires a confirmation service', async () => {
  const root = fixture()
  const [, noAsk] = createTools({ root, now: () => NOW })
  await assert.rejects(noAsk.execute({ sessionIds: [ids.archived] }, exec()), /confirmation/)
  const [, t] = createTools({ root, userQuestions: { ask: async () => ({}) }, now: () => NOW })
  await assert.rejects(t.execute({ sessionIds: ['../../etc'] }, exec()), TypeError)
  await assert.rejects(t.execute({ sessionIds: [] }, exec()), TypeError)
})

test('assertInside blocks paths outside root', () => {
  const root = fixture()
  assert.throws(() => assertInside(path.join(root, 'sessions'), path.join(root, 'proj-live')), /Outside/)
  assert.throws(() => assertInside(path.join(root, 'sessions'), path.join(root, 'sessions')), /Outside/)
})

test('plugin registers both tools and the skill', () => {
  const registered = []; const skills = []; const routes = []
  plugin.apply({
    tools: { register: (d) => registered.push(d.name) },
    skills: { register: (s) => skills.push(s.name) },
    userQuestions: {},
    connection: { fetch: { register: (r) => { routes.push(r); return async () => {} } } },
    effect: (fn) => fn(),
    get: () => undefined,
  })
  assert.deepEqual(registered, ['namse_session_scan', 'namse_session_trash'])
  assert.deepEqual(skills, ['namse-session-cleanup'])
  assert.deepEqual(routes.map((r) => [r.path, r.methods]), [['/api/namse182878-session-delete.delete', ['POST']]])
  assert.deepEqual(plugin.inject, ['tools', 'userQuestions', 'skills', 'connection'])
})
