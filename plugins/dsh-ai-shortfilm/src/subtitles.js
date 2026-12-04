// ASS subtitles straight from the script text (no speech recognition needed), plus the AI label.
// Placement keeps text inside TikTok's safe area (clear of the caption/buttons at the bottom and right).

export const AI_LABEL = 'Nội dung tạo bởi AI'
const MAX_CHARS = 26 // per subtitle line at this font size on a 1080px-wide frame

export function assTime(sec) {
  const cs = Math.max(0, Math.round(sec * 100))
  const h = Math.floor(cs / 360000); const m = Math.floor((cs % 360000) / 6000)
  const s = Math.floor((cs % 6000) / 100); const c = cs % 100
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

/** Escape text so ASS does not read it as override tags or line breaks. */
export function assEscape(text) {
  return String(text).replace(/\\/g, '⧵').replace(/[{}]/g, (c) => (c === '{' ? '｛' : '｝')).replace(/\r?\n/g, ' ')
}

/** Greedy word wrap into at most 2 balanced lines (longer text gets split into several cues). */
export function wrapWords(text, max = MAX_CHARS) {
  const words = String(text).trim().split(/\s+/).filter(Boolean)
  const rows = []
  let row = ''
  for (const w of words) {
    if (row && `${row} ${w}`.length > max) { rows.push(row); row = w } else row = row ? `${row} ${w}` : w
  }
  if (row) rows.push(row)
  return rows
}

/** Split a spoken line into cues of ≤2 rows, timed in proportion to their length. */
export function cuesFor(line) {
  const rows = wrapWords(line.text)
  const groups = []
  for (let i = 0; i < rows.length; i += 2) groups.push(rows.slice(i, i + 2))
  const total = groups.reduce((s, g) => s + g.join(' ').length, 0) || 1
  let t = line.start
  return groups.map((g) => {
    const d = (line.duration * g.join(' ').length) / total
    const cue = { start: t, end: t + d, text: g.map(assEscape).join('\\N') }
    t += d
    return cue
  })
}

/**
 * @param {{ timeline: { scenes: any[], total: number }, aiLabel?: string, showSpeaker?: boolean, font?: string }} a
 */
export function buildAss({ timeline, aiLabel = AI_LABEL, showSpeaker = false, font = 'Arial' }) {
  const events = []
  for (const scene of timeline.scenes) {
    for (const line of scene.lines) {
      for (const cue of cuesFor(line)) {
        const text = showSpeaker && line.speaker ? `{\\c&H66CCFF&}${assEscape(line.speaker)}:{\\r} ${cue.text}` : cue.text
        events.push(`Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Sub,,0,0,0,,${text}`)
      }
    }
  }
  if (aiLabel) events.push(`Dialogue: 1,${assTime(0)},${assTime(timeline.total)},Label,,0,0,0,,${assEscape(aiLabel)}`)
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // Bottom-centre, lifted above TikTok's caption area; right margin clears the action buttons.
    `Style: Sub,${font},64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,2,90,160,560,1`,
    // Small top-left label, inside the safe area.
    `Style: Label,${font},34,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,3,2,0,7,60,60,150,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n')
}
