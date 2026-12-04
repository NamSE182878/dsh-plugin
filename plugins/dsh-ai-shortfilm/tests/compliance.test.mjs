import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAssets } from '../src/assets.js'
import { findTerms } from '../src/compliance.js'
import { placeholderPng, silentWav } from '../src/providers/mock.js'
import { buildCaption, normalizeTag } from '../src/publish.js'
import { createTools } from '../src/tools.js'

const exec = () => ({ signal: new AbortController().signal, agent: { session: null }, callId: 'c1' })
const fakeRun = async (args, opts) => { fs.writeFileSync(path.join(opts.cwd, args.at(-1)), 'fake'); return { stdout: '', stderr: '' } }
const fakeProbe = async () => ({ duration: 1, hasAudio: false, hasVideo: true })

const SCRIPT = `---
title: Mai và chiếc ô
tags: [mua, tinhban]
---
## Cảnh 1
Hình: Cô bé tóc ngắn dưới mưa
Nhân vật: Mai
Lời thoại:
  Mai: Cậu có nghe thấy tiếng mưa không?
Kiểu: ảnh
`

const FAL_IMAGE = { provider: 'fal', model: 'fal-ai/flux/schnell', license: 'Apache-2.0', commercialUse: true }
const PRESET_VOICE = { provider: 'fal', model: 'fal-ai/minimax/speech', voiceId: 'Wise_Woman', commercialUse: true, license: 'x' }

/** A project that should pass: real-looking approved image + preset voice, assembled, with a human edit. */
async function passing({ blockedTerms = [], voice = PRESET_VOICE, image = FAL_IMAGE } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-cmp-'))
  const tools = Object.fromEntries(createTools({ projectsRoot: root, blockedTerms, ffmpeg: { run: fakeRun, probe: fakeProbe } }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'Mai' }, exec())
  const dir = path.join(root, slug)
  await tools.namse_film_script_read.execute({ project: slug }, exec())
  fs.writeFileSync(path.join(dir, 'script.md'), SCRIPT) // the user edits the file by hand
  await tools.namse_film_script_read.execute({ project: slug }, exec())
  const store = createAssets(dir)
  const img = store.add({ kind: 'image', sceneIndex: 1, data: placeholderPng(9, 16, [1, 2, 3]), ext: 'png', ...image, prompt: 'girl in rain' })
  await tools.namse_film_review.execute({ project: slug, assetId: img.id, decision: 'approve' }, exec())
  const v = store.add({ kind: 'voice', sceneIndex: 1, lineIndex: 0, data: silentWav(1), ext: 'wav', ...voice })
  store.update(v.id, { status: 'approved' })
  await tools.namse_film_assemble.execute({ project: slug }, exec())
  return { root, slug, dir, tools, store, img, v }
}

test('findTerms is whole-word, case and accent insensitive', () => {
  assert.deepEqual(findTerms('Một nhân vật giống SƠN TÙNG lắm', ['Sơn Tùng', 'Tùng Dương']), ['Sơn Tùng'])
  // Accent folding is deliberate (catches "son tung"), at the price of rare false hits like "Tùng Lâm" ~ "tùng lắm".
  assert.deepEqual(findTerms('son tung', ['Sơn Tùng']), ['Sơn Tùng'])
  assert.deepEqual(findTerms('pikachuuu', ['Pikachu']), [])
  assert.deepEqual(findTerms('vẽ theo phong cách của Ghibli', ['phong cách của']), ['phong cách của'])
})

test('a clean project passes and gets a publish kit', async () => {
  const { slug, dir, tools } = await passing()
  const c = await tools.namse_film_compliance_check.execute({ project: slug }, exec())
  assert.equal(c.ok, true, c.blockers.join('\n'))
  assert.ok(c.warnings.some((w) => w.includes('Commercial Music Library')))
  assert.ok(!c.warnings.some((w) => w.includes('Chưa ghi nhận lần nào bạn tự sửa')), 'human edit was recorded')

  const p = await tools.namse_film_publish_pack.execute({ project: slug, caption: 'Một đêm mưa, hai người bạn.', tags: ['#Phim Hay'], sponsored: true }, exec())
  assert.ok(p.caption.startsWith('Một đêm mưa, hai người bạn.'))
  assert.deepEqual(p.hashtags, ['#phimngan', '#AI', '#nhanvatAI', '#mua', '#tinhban', '#PhimHay', '#quangcao'])
  const checklist = fs.readFileSync(path.join(dir, 'publish', 'checklist.md'), 'utf8')
  assert.match(checklist, /Nội dung do AI tạo/); assert.match(checklist, /Commercial Music Library/); assert.match(checklist, /công khai nội dung quảng cáo/)
  assert.match(fs.readFileSync(path.join(dir, 'publish', 'credits.md'), 'utf8'), /fal-ai\/flux\/schnell \| Apache-2\.0 \| có/)
  assert.ok(fs.readFileSync(path.join(dir, 'provenance.jsonl'), 'utf8').includes('"type":"publish-pack","author":"human"'))
})

test('blocked: mock assets, unknown licence, cloned or unconfirmed voices', async () => {
  const mockImg = await passing({ image: { provider: 'mock', model: 'mock', mock: true, commercialUse: false } })
  assert.ok((await mockImg.tools.namse_film_compliance_check.execute({ project: mockImg.slug }, exec())).blockers.some((b) => b.includes('mock')))

  const unknown = await passing({ image: { provider: 'fal', model: 'acme/new', commercialUse: null } })
  assert.ok((await unknown.tools.namse_film_compliance_check.execute({ project: unknown.slug }, exec())).blockers.some((b) => b.includes('chưa rõ quyền dùng thương mại')))

  const cloned = await passing({ voice: { ...PRESET_VOICE, cloned: true } })
  assert.ok((await cloned.tools.namse_film_compliance_check.execute({ project: cloned.slug }, exec())).blockers.some((b) => b.includes('clone')))

  const own = await passing({ voice: { source: 'self-recorded' } })
  assert.ok((await own.tools.namse_film_compliance_check.execute({ project: own.slug }, exec())).blockers.some((b) => b.includes('chưa được xác nhận')))
  own.store.update(own.v.id, { confirmedOwnVoice: true })
  assert.equal((await own.tools.namse_film_compliance_check.execute({ project: own.slug }, exec())).ok, true)

  const noPreset = await passing({ voice: { provider: 'fal', model: 'x/tts', commercialUse: true } })
  assert.ok((await noPreset.tools.namse_film_compliance_check.execute({ project: noPreset.slug }, exec())).blockers.some((b) => b.includes('voiceId')))
})

test('blocked: script changed after assembling, or an asset un-approved', async () => {
  const p = await passing()
  fs.appendFileSync(path.join(p.dir, 'script.md'), '\n')
  const c = await p.tools.namse_film_compliance_check.execute({ project: p.slug }, exec())
  assert.ok(c.blockers.some((b) => b.includes('đã thay đổi sau lần dựng')))

  const q = await passing()
  q.store.update(q.img.id, { status: 'rejected' })
  assert.ok((await q.tools.namse_film_compliance_check.execute({ project: q.slug }, exec())).blockers.some((b) => b.includes('không còn được duyệt')))
})

test('blocked: words from blockedTerms; warned: risky phrases', async () => {
  const p = await passing({ blockedTerms: ['Mai và chiếc ô'] })
  const c = await p.tools.namse_film_compliance_check.execute({ project: p.slug }, exec())
  assert.ok(c.blockers.some((b) => b.startsWith('script.md: có từ bị cấm')))

  const q = await passing()
  q.store.update(q.img.id, { prompt: 'girl in the style of a famous studio' })
  const w = await q.tools.namse_film_compliance_check.execute({ project: q.slug }, exec())
  assert.equal(w.ok, true)
  assert.ok(w.warnings.some((x) => x.includes('in the style of')))
})

test('blocked: draft video and no video at all; publish refuses', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-cmp-'))
  const tools = Object.fromEntries(createTools({ projectsRoot: root, ffmpeg: { run: fakeRun, probe: fakeProbe } }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'X' }, exec())
  const none = await tools.namse_film_compliance_check.execute({ project: slug }, exec())
  assert.ok(none.blockers.includes('Chưa dựng video (namse_film_assemble)'))
  await assert.rejects(tools.namse_film_publish_pack.execute({ project: slug }, exec()), (e) => e.code === 'COMPLIANCE')
  assert.ok(!fs.existsSync(path.join(root, slug, 'publish', 'caption.txt')))

  const r = await tools.namse_film_script_read.execute({ project: slug }, exec())
  await tools.namse_film_script_write.execute({ project: slug, text: SCRIPT, baseHash: r.hash }, exec())
  await tools.namse_film_assemble.execute({ project: slug, draft: true }, exec())
  const draft = await tools.namse_film_compliance_check.execute({ project: slug }, exec())
  assert.ok(draft.blockers.some((b) => b.includes('bản nháp')))
  assert.ok(draft.warnings.some((w) => w.includes('tự sửa kịch bản')), 'AI-only script is flagged')
})

test('caption helpers', () => {
  assert.equal(normalizeTag('#Phim Ngắn đẹp'), '#PhimNgandep')
  assert.equal(normalizeTag('###'), '')
  const c = buildCaption({ title: 'Tựa', hook: 'Câu đầu', tags: ['AI', 'ai', 'mới'] })
  assert.equal(c.text.split('\n')[0], 'Tựa — Câu đầu')
  assert.deepEqual(c.hashtags, ['#phimngan', '#AI', '#nhanvatAI', '#moi'])
  assert.ok(buildCaption({ caption: 'x'.repeat(3000) }).text.length <= 2200)
})
