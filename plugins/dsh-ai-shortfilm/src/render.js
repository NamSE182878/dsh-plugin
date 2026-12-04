// namse_film_assemble: project -> timeline -> ffmpeg -> out/video.mp4 + out/manifest.json
import fs from 'node:fs'
import path from 'node:path'
import { assembleVideo } from './assemble.js'
import { createAssets } from './assets.js'
import { probeMedia, runFfmpeg } from './ffmpeg.js'
import { openProject } from './project.js'
import { createProvenance } from './provenance.js'
import { readScript } from './script.js'
import { parseScript } from './shotlist.js'
import { AI_LABEL } from './subtitles.js'
import { buildTimeline } from './timeline.js'

/**
 * @param {{ projectsRoot: string, secrets?: string[], now?: () => Date, ffmpegPath?: string,
 *           run?: (args: string[], opts: object) => Promise<any>, probe?: (file: string, opts?: object) => Promise<any> }} deps
 */
export function createRenderer({ projectsRoot, secrets = [], now = () => new Date(), ffmpegPath = 'ffmpeg', run, probe }) {
  const runner = run ?? ((args, opts) => runFfmpeg(args, { ...opts, ffmpegPath }))
  const prober = probe ?? ((file, opts) => probeMedia(file, { ...opts, ffmpegPath }))

  /** @param {{ project: string, draft?: boolean, showSpeaker?: boolean }} args */
  async function assemble(args, exec = {}) {
    const project = openProject(projectsRoot, args?.project)
    const provenance = createProvenance(project.dir, { secrets, now })
    const store = createAssets(project.dir, { now })
    const script = readScript(project.dir, provenance)
    const { shots, errors } = parseScript(script.text)
    if (errors.length) throw new Error(`script.md còn lỗi định dạng:\n- ${errors.join('\n- ')}`)
    const assets = store.list()
    const draft = Boolean(args?.draft)
    const timeline = await buildTimeline({
      shots, assets, assetPath: store.path, draft,
      durationOf: async (file) => (await prober(file, { signal: exec.signal })).duration,
    })
    if (timeline.missing.length && !draft) {
      const err = new Error(`Chưa đủ tài sản để dựng bản chính (dùng draft: true để dựng bản nháp):\n- ${timeline.missing.join('\n- ')}`)
      err.code = 'INCOMPLETE'
      throw err
    }

    const clipAudio = new Map()
    for (const s of timeline.scenes) {
      if (s.clip && !s.clip.still && !s.clip.lipsync) clipAudio.set(s.clip.id, (await prober(store.path(s.clip), { signal: exec.signal })).hasAudio)
    }
    const { outputs, layers } = await assembleVideo({
      projectDir: project.dir, timeline, assets, assetPath: store.path, run: runner, signal: exec.signal,
      clipHasAudio: (a) => clipAudio.get(a.id) === true, aiLabel: AI_LABEL, showSpeaker: args?.showSpeaker,
    })

    const used = new Set()
    for (const s of timeline.scenes) {
      if (s.image) used.add(s.image.id)
      if (s.clip) used.add(s.clip.id)
      for (const l of s.lines) if (l.voice) used.add(l.voice.id)
    }
    for (const a of assets) if (['sfx', 'music'].includes(a.kind) && a.status === 'approved') used.add(a.id)
    const manifest = {
      createdAt: now().toISOString(),
      draft,
      scriptHash: script.hash,
      totalSeconds: timeline.total,
      aiLabel: AI_LABEL,
      subtitles: 'script',
      hasMusic: layers.music.length > 0,
      assetIds: [...used],
      missing: timeline.missing,
      outputs: outputs.map((o) => path.relative(project.dir, o).split(path.sep).join('/')),
      scenes: timeline.scenes.map((s) => ({ index: s.index, start: s.start, duration: s.duration, image: s.image?.id ?? null, clip: s.clip?.id ?? null, voices: s.lines.map((l) => l.voice?.id ?? null) })),
    }
    fs.writeFileSync(path.join(project.dir, 'out', 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    provenance.append({ type: 'assemble', author: 'ai', draft, totalSeconds: timeline.total, assetIds: manifest.assetIds, outputs: manifest.outputs })
    return { ...manifest, mockUsed: assets.some((a) => used.has(a.id) && a.mock) }
  }

  return { assemble }
}
