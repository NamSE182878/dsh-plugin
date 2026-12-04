import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addPending, readPending } from '../src/queue.js'
import { processQueueAtStartup, queueFileFor } from '../index.js'

const A = 'session-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const B = 'session-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const C = 'session-cccccccc-cccc-cccc-cccc-cccccccccccc'
const D = 'session-dddddddd-dddd-dddd-dddd-dddddddddddd'

function fixture({ archived }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-queue-'))
  for (const id of [A, B, C]) {
    const dir = path.join(root, 'sessions', '--D-proj--', id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), 'x')
  }
  fs.mkdirSync(path.join(root, 'storages'), { recursive: true })
  fs.writeFileSync(path.join(root, 'storages', 'workspace.json'), JSON.stringify({ global: { archivedSessionIds: archived } }))
  return root
}
const quiet = { warn: () => {} }

test('addPending dedupes and ignores junk entries', () => {
  const root = fixture({ archived: [] })
  const file = queueFileFor(root)
  addPending(file, A); addPending(file, A); addPending(file, B)
  assert.deepEqual(readPending(file).map((e) => e.sessionId), [A, B])
  fs.writeFileSync(file, JSON.stringify([{ sessionId: '../x' }, { sessionId: C }]))
  assert.deepEqual(readPending(file).map((e) => e.sessionId), [C])
})

test('startup trashes archived sessions, cancels unarchived ones, keeps locked ones', async () => {
  const root = fixture({ archived: [A, C] })
  const file = queueFileFor(root)
  for (const id of [A, B, C, D]) addPending(file, id)
  const trash = async (paths) => paths.map((p) => {
    if (p.includes(C)) return { path: p, ok: false, error: 'in use' }
    fs.rmSync(p, { recursive: true }); return { path: p, ok: true }
  })
  const results = await processQueueAtStartup({ root, trash, log: quiet })
  assert.deepEqual(Object.fromEntries(results.map((r) => [r.sessionId, r.outcome])),
    { [A]: 'trashed', [B]: 'cancelled', [C]: 'kept', [D]: 'gone' })
  assert.ok(!fs.existsSync(path.join(root, 'sessions', '--D-proj--', A)))
  assert.ok(fs.existsSync(path.join(root, 'sessions', '--D-proj--', B)), 'unarchived session is left alone')
  assert.deepEqual(readPending(file).map((e) => e.sessionId), [C])
})

test('empty queue removes the file', async () => {
  const root = fixture({ archived: [A] })
  const file = queueFileFor(root)
  addPending(file, A)
  const trash = async (paths) => paths.map((p) => { fs.rmSync(p, { recursive: true }); return { path: p, ok: true } })
  await processQueueAtStartup({ root, trash, log: quiet })
  assert.ok(!fs.existsSync(file))
})
