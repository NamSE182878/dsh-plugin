// Parse script.md into a shot list.
//
//   ---
//   title: ...
//   ---
//   ## Cảnh 1
//   Hình: ...
//   Nhân vật: Mai, Bo
//   Lời thoại:
//     Mai: Câu một.
//     Bo: Câu hai.
//   Âm thanh: tiếng mưa
//   Kiểu: ảnh | clip | nói-trước-camera
import { parseFrontMatter } from './frontmatter.js'

export const KINDS = ['image', 'clip', 'talking']

const fold = (s) => String(s).replace(/[đĐ]/g, 'd').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

const FIELD = {
  hinh: 'image', image: 'image', visual: 'image',
  'nhan vat': 'characters', characters: 'characters',
  'loi thoai': 'lines', dialogue: 'lines', thoai: 'lines',
  'am thanh': 'sound', sound: 'sound', sfx: 'sound',
  kieu: 'kind', kind: 'kind', type: 'kind',
}

const KIND = {
  anh: 'image', image: 'image', 'anh tinh': 'image',
  clip: 'clip', video: 'clip',
  'noi-truoc-camera': 'talking', 'noi truoc camera': 'talking', talking: 'talking', lipsync: 'talking',
}

const HEADING = /^##\s+(?:c[aả]nh|canh|scene)\s+(\d+)\s*(.*)$/iu

function parseLine(raw) {
  const m = /^\s*(?:[-*]\s*)?([^:]{1,40}):\s*(.*)$/.exec(raw)
  return m ? { label: m[1].trim(), value: m[2].trim() } : null
}

/** @returns {{ meta: Record<string, any>, shots: any[], errors: string[] }} */
export function parseScript(text) {
  const { meta, body, bodyStartLine } = parseFrontMatter(text)
  const errors = []
  const shots = []
  let shot = null
  let field = null
  const clean = body.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''))
  const lines = clean.split(/\r?\n/)

  const finish = () => {
    if (!shot) return
    if (!shot.image) errors.push(`Cảnh ${shot.index}: thiếu dòng "Hình:"`)
    if (shot.kind === 'talking' && !shot.lines.length) errors.push(`Cảnh ${shot.index}: kiểu nói-trước-camera nhưng không có lời thoại`)
    shots.push(shot)
  }

  lines.forEach((raw, i) => {
    const lineNo = bodyStartLine + i
    const h = HEADING.exec(raw.trim())
    if (h) {
      finish()
      shot = { index: Number(h[1]), title: h[2].trim(), line: lineNo, image: '', characters: [], lines: [], sound: '', kind: 'image' }
      field = null
      return
    }
    if (/^#{1,6}\s/.test(raw.trim())) { finish(); shot = null; field = null; return }
    if (!shot || !raw.trim()) return
    const parsed = parseLine(raw)
    const key = parsed ? FIELD[fold(parsed.label)] : undefined
    if (key) {
      field = key
      const v = parsed.value
      if (key === 'image') shot.image = v
      else if (key === 'sound') shot.sound = v
      else if (key === 'characters') shot.characters = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean)
      else if (key === 'kind') {
        const k = KIND[fold(v)]
        if (!k) errors.push(`Cảnh ${shot.index}: kiểu "${v}" không hợp lệ (ảnh | clip | nói-trước-camera)`)
        else shot.kind = k
      } else if (key === 'lines' && v) {
        const d = parseLine(v)
        shot.lines.push(d ? { speaker: d.label, text: d.value } : { speaker: 'Người dẫn', text: v })
      }
      return
    }
    // Continuation lines belong to the last field.
    if (field === 'lines') {
      const d = parseLine(raw)
      if (d && d.value) shot.lines.push({ speaker: d.label, text: d.value })
      else if (raw.trim()) shot.lines.push({ speaker: 'Người dẫn', text: raw.trim() })
    } else if (field === 'image') shot.image = `${shot.image} ${raw.trim()}`.trim()
    else if (field === 'sound') shot.sound = `${shot.sound} ${raw.trim()}`.trim()
  })
  finish()

  // Placeholder text from the template is not real content.
  for (const s of shots) {
    if (/^\(.*\)$/.test(s.image)) { s.image = ''; errors.push(`Cảnh ${s.index}: "Hình:" vẫn là chữ mẫu`) }
    s.lines = s.lines.filter((l) => !/^\(.*\)$/.test(l.text))
  }
  const seen = new Set()
  for (const s of shots) {
    if (seen.has(s.index)) errors.push(`Cảnh ${s.index}: số cảnh bị trùng`)
    seen.add(s.index)
  }
  if (!shots.length) errors.push('Không có cảnh nào (cần các khối "## Cảnh N")')
  return { meta, shots, errors }
}
