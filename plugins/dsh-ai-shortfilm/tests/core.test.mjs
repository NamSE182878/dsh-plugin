import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initProject, listProjects, projectDir, slugify } from '../src/project.js'
import { createProvenance, scrub } from '../src/provenance.js'
import { lineDiff, readScript, writeScript } from '../src/script.js'
import { parseScript } from '../src/shotlist.js'
import { createTools } from '../src/tools.js'
import * as plugin from '../index.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-'))
const exec = () => ({ signal: new AbortController().signal, agent: { session: null }, callId: 'c1' })
const NOW = () => new Date('2026-12-04T00:00:00Z')

test('slugify handles Vietnamese and junk', () => {
  assert.equal(slugify('Cô gái & Mặt Trăng!'), 'co-gai-mat-trang')
  assert.equal(slugify('Đường về nhà'), 'duong-ve-nha')
  assert.equal(slugify('!!!'), '')
})

test('projectDir rejects traversal and bad slugs', () => {
  const root = tmp()
  assert.throws(() => projectDir(root, '../x'), TypeError)
  assert.throws(() => projectDir(root, 'A B'), TypeError)
  assert.equal(projectDir(root, 'ok-1'), path.join(root, 'ok-1'))
})

test('initProject creates layout and unique slugs', () => {
  const root = tmp()
  const a = initProject({ root, title: 'Phim Một', now: NOW })
  const b = initProject({ root, title: 'Phim Một', now: NOW })
  assert.equal(a.slug, 'phim-mot'); assert.equal(b.slug, 'phim-mot-2')
  for (const sub of ['characters', 'shots', 'audio/voice', 'out', 'publish']) assert.ok(fs.existsSync(path.join(a.dir, sub)), sub)
  assert.ok(fs.readFileSync(path.join(a.dir, 'script.md'), 'utf8').includes('title: Phim Một'))
  assert.deepEqual(listProjects(root).map((p) => p.slug).sort(), ['phim-mot', 'phim-mot-2'])
  assert.throws(() => initProject({ root, title: '  ' }), TypeError)
})

test('lineDiff reports changed lines only', () => {
  const d = lineDiff('a\nb\nc\nd', 'a\nB\nc\nd\ne')
  assert.deepEqual(d.lines, ['-b', '+B', '+e'])
  assert.equal(d.removed, 1); assert.equal(d.added, 2)
  assert.equal(d.startLine, 2)
  assert.deepEqual(lineDiff('x', 'x').lines, [])
})

test('human edits to script.md are detected and logged once', () => {
  const root = tmp()
  const p = initProject({ root, title: 'Test', now: NOW })
  const prov = createProvenance(p.dir, { now: NOW })
  const first = readScript(p.dir, prov)
  assert.equal(first.humanEdit, null)
  fs.appendFileSync(path.join(p.dir, 'script.md'), '\n## Cảnh 2\nHình: mưa\n')
  const second = readScript(p.dir, prov)
  assert.ok(second.humanEdit.added >= 2)
  assert.equal(readScript(p.dir, prov).humanEdit, null, 'logged only once')
  const types = prov.read().map((e) => e.type)
  assert.deepEqual(types, ['script-baseline', 'script-edit'])
  assert.equal(prov.read()[1].author, 'human')
})

test('writeScript refuses to overwrite unseen user edits', () => {
  const root = tmp()
  const p = initProject({ root, title: 'Test', now: NOW })
  const prov = createProvenance(p.dir, { now: NOW })
  const { hash } = readScript(p.dir, prov)
  fs.writeFileSync(path.join(p.dir, 'script.md'), 'user rewrote everything\n')
  assert.throws(() => writeScript(p.dir, prov, { text: 'ai draft', baseHash: hash }), (e) => e.code === 'CONFLICT')
  assert.equal(fs.readFileSync(path.join(p.dir, 'script.md'), 'utf8'), 'user rewrote everything\n')
  const fresh = readScript(p.dir, prov)
  const out = writeScript(p.dir, prov, { text: 'ai draft v2\n', baseHash: fresh.hash })
  assert.equal(out.changed, true)
  assert.equal(prov.read().at(-1).author, 'ai')
  assert.equal(readScript(p.dir, prov).humanEdit, null, 'own write is not a human edit')
})

test('provenance never stores secrets', () => {
  const root = tmp()
  const secret = 'fal-key-1234567890'
  const prov = createProvenance(root, { secrets: [secret], now: NOW })
  prov.append({ type: 'x', url: `https://x?key=${secret}`, nested: [{ k: secret }] })
  const raw = fs.readFileSync(prov.file, 'utf8')
  assert.ok(!raw.includes(secret)); assert.ok(raw.includes('[redacted]'))
  assert.deepEqual(scrub({ a: 1 }, []), { a: 1 })
})

const SAMPLE = `---
title: Mai và Bo
duration: 45
characters: [Mai, Bo]
---

<!-- ghi chú -->
## Cảnh 1 Mở đầu
Hình: Mai đứng dưới mưa,
  ánh đèn neon
Nhân vật: Mai, Bo
Lời thoại:
  Mai: Cậu có nghe thấy không?
  Bo: Nghe gì cơ?
Âm thanh: tiếng mưa
Kiểu: nói-trước-camera

## Canh 2
Hình: Thành phố từ trên cao
Lời thoại: Đêm đó, không ai ngủ.
Kieu: clip

## Cảnh 3
Hình: (mô tả)
Kiểu: phim
`

test('parseScript reads fields, continuations and reports errors', () => {
  const r = parseScript(SAMPLE)
  assert.deepEqual(r.meta, { title: 'Mai và Bo', duration: 45, characters: ['Mai', 'Bo'] })
  assert.equal(r.shots.length, 3)
  const [s1, s2] = r.shots
  assert.equal(s1.image, 'Mai đứng dưới mưa, ánh đèn neon')
  assert.deepEqual(s1.characters, ['Mai', 'Bo'])
  assert.deepEqual(s1.lines, [{ speaker: 'Mai', text: 'Cậu có nghe thấy không?' }, { speaker: 'Bo', text: 'Nghe gì cơ?' }])
  assert.equal(s1.kind, 'talking'); assert.equal(s1.sound, 'tiếng mưa')
  assert.equal(s2.kind, 'clip')
  assert.deepEqual(s2.lines, [{ speaker: 'Người dẫn', text: 'Đêm đó, không ai ngủ.' }])
  assert.ok(r.errors.some((e) => e.includes('Cảnh 3') && e.includes('phim')))
  assert.ok(r.errors.some((e) => e.includes('Cảnh 3') && e.includes('chữ mẫu')))
  assert.ok(parseScript('no shots').errors.length)
})

test('template script parses with only placeholder errors', () => {
  const root = tmp()
  const p = initProject({ root, title: 'T', now: NOW })
  const r = parseScript(fs.readFileSync(path.join(p.dir, 'script.md'), 'utf8'))
  assert.equal(r.shots.length, 1)
  assert.deepEqual(r.shots[0].lines, [])
  assert.deepEqual(r.errors, ['Cảnh 1: "Hình:" vẫn là chữ mẫu'])
})

test('tools work end to end', async () => {
  const root = tmp()
  const tools = Object.fromEntries(createTools({ projectsRoot: root, now: NOW }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'Mai và Bo' }, exec())
  const read = await tools.namse_film_script_read.execute({ project: slug }, exec())
  await tools.namse_film_script_write.execute({ project: slug, text: SAMPLE, baseHash: read.hash }, exec())
  const shots = await tools.namse_film_shotlist.execute({ project: slug }, exec())
  assert.equal(shots.shots.length, 3)
  assert.ok(tools.namse_film_shotlist.output.render({}, shots)[0].text.includes('nói-trước-camera'))
  await assert.rejects(tools.namse_film_script_read.execute({ project: '../etc' }, exec()), TypeError)
  const list = await tools.namse_film_project_list.execute({}, exec())
  assert.deepEqual(list.projects.map((p) => p.slug), [slug])
})

test('plugin registers tools and every valid skill', () => {
  const registered = []; const skills = []
  plugin.apply({ tools: { register: (d) => registered.push(d.name) }, skills: { register: (s) => skills.push(s.name) }, connection: { fetch: { register: () => () => {} } }, effect: (fn) => fn() }, { projectsRoot: tmp() })
  assert.deepEqual(registered, ['namse_film_project_init', 'namse_film_project_list', 'namse_film_script_read', 'namse_film_script_write', 'namse_film_shotlist',
    'namse_film_generate_image', 'namse_film_generate_clip', 'namse_film_review', 'namse_film_assets', 'namse_film_assemble',
    'namse_film_compliance_check', 'namse_film_publish_pack'])
  assert.deepEqual(skills, plugin.loadSkills().map((s) => s.name))
})

test('loadSkills validates format and folder name', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'good')); fs.writeFileSync(path.join(dir, 'good', 'SKILL.md'), '---\nname: good\ndescription: ok\n---\nbody')
  assert.deepEqual(plugin.loadSkills(dir).map((s) => s.name), ['good'])
  fs.mkdirSync(path.join(dir, 'bad')); fs.writeFileSync(path.join(dir, 'bad', 'SKILL.md'), '---\nname: other\ndescription: x\n---\nbody')
  assert.throws(() => plugin.loadSkills(dir), /must match/)
  assert.deepEqual(plugin.loadSkills(path.join(dir, 'missing')), [])
})

test('resolveConfig reads FAL_KEY into memory only', () => {
  const c = plugin.resolveConfig({ projectsRoot: 'X' }, { FAL_KEY: 'k-123456' })
  assert.equal(c.projectsRoot, 'X'); assert.deepEqual(c.secrets, ['k-123456'])
  assert.equal(plugin.resolveConfig({ fal: { apiKey: 'cfg-123456' } }, { FAL_KEY: 'env' }).falKey, 'cfg-123456')
})
