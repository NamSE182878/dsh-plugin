import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { audioGraph, segmentArgs } from '../src/assemble.js'
import { createAssets } from '../src/assets.js'
import { checkFfmpeg, parseProbe, probeMedia } from '../src/ffmpeg.js'
import { silentWav } from '../src/providers/mock.js'
import { assEscape, assTime, buildAss, cuesFor, wrapWords } from '../src/subtitles.js'
import { buildTimeline, LINE_GAP, SCENE_PAD, SILENT_SCENE } from '../src/timeline.js'
import { createTools } from '../src/tools.js'

const exec = () => ({ signal: new AbortController().signal, agent: { session: null }, callId: 'c1' })

const SCRIPT = `---
title: T
---
## Cảnh 1
Hình: Mai dưới mưa
Nhân vật: Mai
Lời thoại:
  Mai: Cậu có nghe thấy tiếng mưa không?
  Bo: Có {chứ}.
Kiểu: ảnh

## Cảnh 2
Hình: Thành phố về đêm
Kiểu: clip
`

test('ASS helpers: time, escaping, wrapping', () => {
  assert.equal(assTime(0), '0:00:00.00')
  assert.equal(assTime(3725.456), '1:02:05.46')
  assert.ok(!/[{}\\]/.test(assEscape('a {b} \\N c')))
  assert.deepEqual(wrapWords('một hai ba bốn năm sáu bảy tám chín mười mười một', 12), ['một hai ba', 'bốn năm sáu', 'bảy tám chín', 'mười mười', 'một'])
  const cues = cuesFor({ text: 'một hai ba bốn năm sáu bảy tám chín mười mười một mười hai mười ba mười bốn mười lăm mười sáu', start: 2, duration: 6 })
  assert.ok(cues.length >= 2)
  assert.equal(cues[0].start, 2)
  assert.ok(Math.abs(cues.at(-1).end - 8) < 1e-9, 'cues fill the spoken time')
})

test('buildAss: subtitles from script and an AI label for the whole video', () => {
  const timeline = { total: 10, scenes: [{ lines: [{ speaker: 'Mai', text: 'Xin chào {bạn}', start: 1, duration: 2 }] }] }
  const ass = buildAss({ timeline })
  assert.match(ass, /PlayResX: 1080/)
  assert.match(ass, /Dialogue: 0,0:00:01\.00,0:00:03\.00,Sub,,0,0,0,,Xin chào ｛bạn｝/)
  assert.match(ass, /Dialogue: 1,0:00:00\.00,0:00:10\.00,Label,,0,0,0,,Nội dung tạo bởi AI/)
  assert.match(buildAss({ timeline, showSpeaker: true }), /Mai:/)
})

test('timeline: voice length sets scene length; missing items are listed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'))
  const store = createAssets(dir)
  const v0 = store.add({ kind: 'voice', sceneIndex: 1, lineIndex: 0, data: silentWav(2), ext: 'wav' })
  store.update(v0.id, { status: 'approved' })
  const img = store.add({ kind: 'image', sceneIndex: 1, data: Buffer.from('x'), ext: 'png' })
  store.update(img.id, { status: 'approved' })
  const shots = [
    { index: 1, kind: 'image', lines: [{ speaker: 'Mai', text: 'a b c' }, { speaker: 'Bo', text: 'Có chứ' }] },
    { index: 2, kind: 'clip', lines: [] },
  ]
  const tl = await buildTimeline({ shots, assets: store.list(), assetPath: store.path, draft: true })
  const [s1, s2] = tl.scenes
  assert.equal(s1.lines[0].duration, 2)
  assert.equal(s1.lines[1].start, 2 + LINE_GAP)
  assert.equal(s1.duration, Math.round((2 + LINE_GAP + s1.lines[1].duration + SCENE_PAD) * 1000) / 1000)
  assert.equal(s2.start, s1.duration); assert.equal(s2.duration, SILENT_SCENE)
  assert.equal(tl.total, Math.round((s1.duration + s2.duration) * 1000) / 1000)
  assert.equal(tl.missing.length, 3, 'Bo voice, scene 2 image, scene 2 clip')
})

test('segment args: still image zooms for the exact frame count; clips loop and trim', () => {
  const img = segmentArgs({ input: 'a.png', isVideo: false, duration: 2, out: 'seg.mp4' })
  assert.ok(img.join(' ').includes('zoompan=') && img.includes('60'))
  assert.equal(img.at(-1), 'seg.mp4')
  const vid = segmentArgs({ input: 'c.mp4', isVideo: true, duration: 3.5, out: 'seg.mp4' })
  assert.deepEqual(vid.slice(0, 6), ['-stream_loop', '-1', '-i', 'c.mp4', '-t', '3.500'])
  assert.ok(vid.includes('-an'))
})

test('audio graph: voices delayed, beds ducked under voices, loudness normalised', () => {
  const g = audioGraph({ voices: [{ file: 'v0.wav', start: 0 }, { file: 'v1.wav', start: 2.25 }], beds: [{ file: 's.wav', start: 0, duration: 4, volume: 0.5 }], total: 6 })
  assert.deepEqual(g.inputs, ['-i', 'v0.wav', '-i', 'v1.wav', '-i', 's.wav'])
  assert.match(g.graph, /\[1:a\].*adelay=2250\|2250\[v1\]/)
  assert.match(g.graph, /\[2:a\].*atrim=duration=4\.000,volume=0\.5/)
  assert.match(g.graph, /\[bed\]\[vkey\]sidechaincompress/)
  assert.match(g.graph, /loudnorm=I=-14/)
  const silent = audioGraph({ voices: [], beds: [], total: 3 })
  assert.deepEqual(silent.inputs, [])
  assert.match(silent.graph, /^anullsrc/)
  assert.ok(!silent.graph.includes('sidechain'))
  const looped = audioGraph({ voices: [], beds: [{ file: 'm.mp3', loop: true }], total: 3 })
  assert.deepEqual(looped.inputs, ['-stream_loop', '-1', '-i', 'm.mp3'])
})

test('parseProbe reads duration and streams', () => {
  const p = parseProbe('Input #0\n  Duration: 00:01:02.50, start: 0\n  Stream #0:0(und): Video: h264\n  Stream #0:1(und): Audio: aac\n')
  assert.deepEqual(p, { duration: 62.5, hasAudio: true, hasVideo: true })
  assert.deepEqual(parseProbe(''), { duration: null, hasAudio: false, hasVideo: false })
})

async function project({ run, probe } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ai-shortfilm-asm-'))
  const yes = { ask: async (q) => ({ answers: [{ id: q.questions[0].id, selected: [q.questions[0].options[0].label] }] }) }
  const tools = Object.fromEntries(createTools({ projectsRoot: root, userQuestions: yes, ffmpeg: { run, probe } }).map((t) => [t.name, t]))
  const { slug } = await tools.namse_film_project_init.execute({ title: 'T' }, exec())
  const r = await tools.namse_film_script_read.execute({ project: slug }, exec())
  await tools.namse_film_script_write.execute({ project: slug, text: SCRIPT, baseHash: r.hash }, exec())
  return { root, slug, dir: path.join(root, slug), tools }
}

const fakeRun = (calls) => async (args, opts) => {
  calls.push(args)
  fs.writeFileSync(path.join(opts.cwd, args.at(-1)), 'fake')
  return { stdout: '', stderr: '' }
}
const fakeProbe = async () => ({ duration: 1.5, hasAudio: false, hasVideo: true })

test('assemble: refuses a final cut while assets are missing', async () => {
  const calls = []
  const { slug, tools } = await project({ run: fakeRun(calls), probe: fakeProbe })
  await assert.rejects(tools.namse_film_assemble.execute({ project: slug }, exec()), /Cảnh 1: chưa có ảnh/)
  assert.equal(calls.length, 0)
})

test('assemble: draft with mock assets writes outputs, manifest and provenance', async () => {
  const calls = []
  const { slug, dir, tools } = await project({ run: fakeRun(calls), probe: fakeProbe })
  const img = await tools.namse_film_generate_image.execute({ project: slug, scene: 1, provider: 'mock' }, exec())
  await tools.namse_film_review.execute({ project: slug, assetId: img.asset.id, decision: 'approve' }, exec())
  const r = await tools.namse_film_assemble.execute({ project: slug, draft: true }, exec())
  assert.deepEqual(r.outputs, ['out/video.mp4'])
  assert.equal(r.mockUsed, true); assert.equal(r.hasMusic, false)
  assert.ok(fs.existsSync(path.join(dir, 'out', 'video.mp4')))
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'manifest.json'), 'utf8'))
  assert.equal(manifest.aiLabel, 'Nội dung tạo bởi AI'); assert.ok(manifest.assetIds.includes(img.asset.id))
  assert.equal(calls.length, 2 + 1 + 1 + 1, '2 segments, concat, mix, mux')
  assert.ok(calls.at(-1).includes('ass=subs.ass'))
  assert.match(fs.readFileSync(path.join(dir, 'out', 'subs.ass'), 'utf8'), /Có ｛chứ｝\./)
  assert.ok(fs.readFileSync(path.join(dir, 'provenance.jsonl'), 'utf8').includes('"type":"assemble"'))
  assert.ok(tools.namse_film_assemble.output.render({}, r)[0].text.includes('Commercial Music Library'))
})

test('assemble: music produces a second version without music', async () => {
  const calls = []
  const { slug, dir, tools } = await project({ run: fakeRun(calls), probe: fakeProbe })
  const store = createAssets(dir)
  const m = store.add({ kind: 'music', sceneIndex: null, data: silentWav(1), ext: 'wav', source: 'test' })
  store.update(m.id, { status: 'approved' })
  const r = await tools.namse_film_assemble.execute({ project: slug, draft: true }, exec())
  assert.deepEqual(r.outputs, ['out/video.mp4', 'out/video_nomusic.mp4'])
  assert.equal(r.hasMusic, true)
})

test('real ffmpeg render (skipped when ffmpeg is not installed)', async (t) => {
  const ff = await checkFfmpeg()
  if (!ff.ok) return t.skip(ff.error ? 'ffmpeg not installed' : `ffmpeg lacks filters: ${ff.missing.join(', ')}`)
  const { slug, dir, tools } = await project()
  const img = await tools.namse_film_generate_image.execute({ project: slug, scene: 1, provider: 'mock' }, exec())
  await tools.namse_film_review.execute({ project: slug, assetId: img.asset.id, decision: 'approve' }, exec())
  const store = createAssets(dir)
  const v = store.add({ kind: 'voice', sceneIndex: 1, lineIndex: 0, data: silentWav(1.2), ext: 'wav' })
  store.update(v.id, { status: 'approved' })
  const r = await tools.namse_film_assemble.execute({ project: slug, draft: true }, exec())
  const info = await probeMedia(path.join(dir, 'out', 'video.mp4'))
  assert.ok(info.hasVideo && info.hasAudio)
  assert.ok(Math.abs(info.duration - r.totalSeconds) < 0.3, `duration ${info.duration} vs ${r.totalSeconds}`)
})
