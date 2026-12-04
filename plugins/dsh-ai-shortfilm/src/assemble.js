// Build the final 1080x1920 video:
//   1. one silent segment per scene (still image with slow zoom, or the clip trimmed/looped to the scene length)
//   2. concat segments
//   3. mix audio: voices on the timeline; SFX / clip ambience / music ducked under voices; loudness -14 LUFS
//   4. burn subtitles + AI label, mux -> out/video.mp4 (and out/video_nomusic.mp4 when music is mixed in)
import fs from 'node:fs'
import path from 'node:path'
import { placeholderPng } from './providers/mock.js'
import { buildAss } from './subtitles.js'

export const W = 1080
export const H = 1920
export const FPS = 30
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS)]
const AMBIENCE_VOLUME = 0.15
const SFX_VOLUME = 0.5
const MUSIC_VOLUME = 0.25

const sec = (n) => (Math.round(n * 1000) / 1000).toFixed(3)

/** ffmpeg args for one silent scene segment. */
export function segmentArgs({ input, isVideo, duration, out }) {
  const frames = Math.max(1, Math.round(duration * FPS))
  if (isVideo) {
    return ['-stream_loop', '-1', '-i', input, '-t', sec(duration),
      '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},format=yuv420p`,
      '-an', ...ENC, out]
  }
  // Slow push-in to ~1.10x over the scene; upscale first so the zoom does not shimmer.
  const rate = (0.1 / frames).toFixed(6)
  return ['-i', input,
    '-vf', `scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560,zoompan=z='min(zoom+${rate},1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS},format=yuv420p`,
    '-frames:v', String(frames), '-an', ...ENC, out]
}

/**
 * Audio filter graph. voices/beds: [{ file, start, duration?, volume? }]. Input order: voices then beds.
 * @returns {{ inputs: string[], graph: string }}
 */
export function audioGraph({ voices, beds, total }) {
  const inputs = []; const parts = []
  const norm = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo'
  const delayed = (i, start) => { const ms = Math.round(start * 1000); return `adelay=${ms}|${ms}` }
  const mix = (labels, out) => (labels.length === 1 ? `${labels[0]}anull[${out}]` : `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0[${out}]`)
  const T = sec(total)

  const vLabels = voices.map((v, i) => {
    inputs.push('-i', v.file)
    parts.push(`[${i}:a]${norm},${delayed(i, v.start)}[v${i}]`)
    return `[v${i}]`
  })
  if (vLabels.length) parts.push(mix(vLabels, 'vmix'), `[vmix]apad,atrim=duration=${T}[voice]`)
  else parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${T},${norm}[voice]`)

  if (!beds.length) {
    parts.push(`[voice]loudnorm=I=-14:TP=-1.5:LRA=11,${norm}[aout]`)
    return { inputs, graph: parts.join(';') }
  }
  const bLabels = beds.map((b, j) => {
    const idx = voices.length + j
    inputs.push(...(b.loop ? ['-stream_loop', '-1'] : []), '-i', b.file)
    const trim = b.duration != null ? `atrim=duration=${sec(b.duration)},` : ''
    parts.push(`[${idx}:a]${norm},${trim}volume=${b.volume ?? 1},${delayed(idx, b.start ?? 0)}[b${j}]`)
    return `[b${j}]`
  })
  parts.push(
    mix(bLabels, 'bmix'),
    `[bmix]apad,atrim=duration=${T}[bed]`,
    '[voice]asplit=2[vkey][vmain]',
    // Bed drops while someone speaks, comes back in pauses.
    '[bed][vkey]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=350[duck]',
    '[vmain][duck]amix=inputs=2:normalize=0:dropout_transition=0[mixed]',
    `[mixed]loudnorm=I=-14:TP=-1.5:LRA=11,${norm}[aout]`,
  )
  return { inputs, graph: parts.join(';') }
}

/** Voices, beds (sfx + clip ambience) and music for a timeline. */
export function audioLayers({ timeline, assets, assetPath, clipHasAudio = () => false }) {
  const voices = []; const beds = []; const music = []
  for (const scene of timeline.scenes) {
    for (const line of scene.lines) if (line.voice) voices.push({ file: assetPath(line.voice), start: line.start })
    if (scene.clip && !scene.clip.still && !scene.clip.lipsync && clipHasAudio(scene.clip)) {
      beds.push({ file: assetPath(scene.clip), start: scene.start, duration: scene.duration, volume: AMBIENCE_VOLUME, loop: true })
    }
    const sfx = assets.filter((a) => a.kind === 'sfx' && a.sceneIndex === scene.index && a.status === 'approved').at(-1)
    if (sfx) beds.push({ file: assetPath(sfx), start: scene.start, duration: scene.duration, volume: SFX_VOLUME })
  }
  const track = assets.filter((a) => a.kind === 'music' && a.status === 'approved').at(-1)
  if (track) music.push({ file: assetPath(track), start: 0, duration: timeline.total, volume: MUSIC_VOLUME, loop: true, asset: track })
  return { voices, beds, music }
}

/**
 * @param {{ projectDir: string, timeline: any, assets: any[], assetPath: (a: any) => string,
 *           run: (args: string[], opts: { cwd: string, signal?: AbortSignal }) => Promise<any>,
 *           clipHasAudio?: (asset: any) => boolean, signal?: AbortSignal, aiLabel?: string, showSpeaker?: boolean,
 *           onProgress?: (msg: string) => void }} a
 */
export async function assembleVideo({ projectDir, timeline, assets, assetPath, run, clipHasAudio, signal, aiLabel, showSpeaker, onProgress = () => {} }) {
  const outDir = path.join(projectDir, 'out')
  const work = path.join(outDir, 'build')
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  const opts = { cwd: work, signal }

  // 1. segments
  const segs = []
  for (const scene of timeline.scenes) {
    signal?.throwIfAborted?.()
    const name = `seg-${String(scene.index).padStart(2, '0')}.mp4`
    const src = scene.clip ?? scene.image
    let input; let isVideo = false
    if (src) {
      input = assetPath(src)
      isVideo = src.kind === 'clip' && !src.still
    } else {
      input = path.join(work, `placeholder-${scene.index}.png`)
      fs.writeFileSync(input, placeholderPng(W, H, [60, 60, 70]))
    }
    onProgress(`Dựng Cảnh ${scene.index}`)
    await run(segmentArgs({ input, isVideo, duration: scene.duration, out: name }), opts)
    segs.push(name)
  }

  // 2. concat (same codec/size/fps, so stream copy)
  fs.writeFileSync(path.join(work, 'segments.txt'), segs.map((s) => `file '${s}'`).join('\n'))
  await run(['-f', 'concat', '-safe', '0', '-i', 'segments.txt', '-c', 'copy', 'video_silent.mp4'], opts)

  // 3. audio
  const layers = audioLayers({ timeline, assets, assetPath, clipHasAudio })
  const mixes = [{ name: 'mix.wav', beds: [...layers.beds, ...layers.music] }]
  if (layers.music.length) mixes.push({ name: 'mix_nomusic.wav', beds: layers.beds })
  for (const m of mixes) {
    onProgress('Trộn âm thanh')
    const { inputs, graph } = audioGraph({ voices: layers.voices, beds: m.beds, total: timeline.total })
    await run([...inputs, '-filter_complex', graph, '-map', '[aout]', '-t', sec(timeline.total), '-c:a', 'pcm_s16le', m.name], opts)
  }

  // 4. subtitles + label, mux
  fs.writeFileSync(path.join(work, 'subs.ass'), buildAss({ timeline, aiLabel, showSpeaker }))
  const outputs = []
  for (const m of mixes) {
    const final = m.name === 'mix.wav' ? 'video.mp4' : 'video_nomusic.mp4'
    onProgress(`Xuất ${final}`)
    await run(['-i', 'video_silent.mp4', '-i', m.name, '-vf', 'ass=subs.ass', '-map', '0:v', '-map', '1:a',
      ...ENC, '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final], opts)
    fs.renameSync(path.join(work, final), path.join(outDir, final))
    outputs.push(path.join(outDir, final))
  }
  fs.copyFileSync(path.join(work, 'subs.ass'), path.join(outDir, 'subs.ass'))
  return { outputs, layers }
}
