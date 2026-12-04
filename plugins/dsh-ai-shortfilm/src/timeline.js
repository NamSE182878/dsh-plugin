// Turn the shot list + approved assets into a timeline: scene start/duration, and when each line is spoken.
// Spoken line length decides scene length (plan B2), so voices are the clock.
import fs from 'node:fs'
import { estimateSpeechSeconds, wavSeconds } from './providers/mock.js'

export const LINE_GAP = 0.25 // pause between two lines
export const SCENE_PAD = 0.6 // breath at the end of a scene
export const SILENT_SCENE = 2.5 // scene with no dialogue
export const MIN_SCENE = 1.5

const round = (n) => Math.round(n * 1000) / 1000

/** Approved voice asset for line `lineIndex` of a scene. */
export function voiceFor(assets, sceneIndex, lineIndex) {
  return assets.filter((a) => a.kind === 'voice' && a.sceneIndex === sceneIndex && a.lineIndex === lineIndex && a.status === 'approved').at(-1) ?? null
}

/**
 * @param {{ shots: any[], assets: any[], assetPath: (a: any) => string,
 *           durationOf?: (file: string) => Promise<number | null>, draft?: boolean }} a
 * @returns {Promise<{ scenes: any[], total: number, missing: string[] }>}
 */
export async function buildTimeline({ shots, assets, assetPath, durationOf, draft = false }) {
  const missing = []
  const scenes = []
  let t = 0
  for (const shot of shots) {
    const image = assets.filter((a) => a.kind === 'image' && !a.character && a.sceneIndex === shot.index && a.status === 'approved').at(-1) ?? null
    const clip = shot.kind !== 'image'
      ? assets.filter((a) => a.kind === 'clip' && a.sceneIndex === shot.index && a.status === 'approved').at(-1) ?? null
      : null
    if (!image && !clip) missing.push(`Cảnh ${shot.index}: chưa có ảnh được duyệt`)
    if (shot.kind !== 'image' && !clip) missing.push(`Cảnh ${shot.index}: kiểu ${shot.kind === 'clip' ? 'clip' : 'nói-trước-camera'} nhưng chưa có clip được duyệt${draft ? ' (bản nháp dùng ảnh tĩnh)' : ''}`)

    const lines = []
    let cursor = 0
    for (const [i, line] of shot.lines.entries()) {
      const v = voiceFor(assets, shot.index, i)
      let seconds = null
      if (v) {
        const file = assetPath(v)
        seconds = file.endsWith('.wav') && fs.existsSync(file) ? wavSeconds(fs.readFileSync(file)) : null
        if (seconds == null && durationOf) seconds = await durationOf(file)
        if (seconds == null) missing.push(`Cảnh ${shot.index}, câu ${i + 1}: không đọc được độ dài file giọng`)
      } else {
        missing.push(`Cảnh ${shot.index}, câu ${i + 1}: chưa có giọng được duyệt${draft ? ' (bản nháp để im lặng)' : ''}`)
      }
      if (seconds == null) seconds = estimateSpeechSeconds(line.text)
      lines.push({ index: i, speaker: line.speaker, text: line.text, voice: v, start: round(t + cursor), duration: round(seconds) })
      cursor += seconds + LINE_GAP
    }
    const duration = round(Math.max(MIN_SCENE, lines.length ? cursor - LINE_GAP + SCENE_PAD : SILENT_SCENE))
    scenes.push({ index: shot.index, kind: shot.kind, image, clip, start: round(t), duration, lines })
    t += duration
  }
  return { scenes, total: round(t), missing }
}
