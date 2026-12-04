// Character bible files: characters/<name>.md and characters/<name>/ref.<ext>
// (format defined by the film-character-bible skill).
import fs from 'node:fs'
import path from 'node:path'
import { slugify } from './project.js'

export const REF_EXTS = ['png', 'jpg', 'jpeg', 'webp']
export const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** Folder/file stem for a character: the name as written if it is a safe file name, else its slug. */
function stems(name) {
  const raw = String(name ?? '').trim()
  const out = []
  if (raw && !/[\\/:*?"<>|]|^\.|\.\./.test(raw)) out.push(raw)
  const slug = slugify(raw)
  if (slug && !out.includes(slug)) out.push(slug)
  return out
}

function section(md, title) {
  const re = new RegExp(`^##\\s*${title}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'imu')
  return re.exec(md)?.[1]?.trim() ?? ''
}

/**
 * @returns {null | { name: string, file: string, appearance: string, outfit: string, voiceId: string, voiceSource: string, ref: null | { file: string, mime: string } }}
 */
export function readCharacter(projectDir, name) {
  const dir = path.join(projectDir, 'characters')
  for (const stem of stems(name)) {
    const file = path.join(dir, `${stem}.md`)
    const refDir = path.join(dir, stem)
    const refExt = REF_EXTS.find((e) => fs.existsSync(path.join(refDir, `ref.${e}`)))
    if (!fs.existsSync(file) && !refExt) continue
    const md = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    const appearance = section(md, 'Ngoại hình').replace(/^\(.*\)$/gm, '').replace(/\s+/g, ' ').trim()
    const outfit = /Mặc định:\s*([^\n]+)/i.exec(section(md, 'Trang phục'))?.[1]?.trim() ?? ''
    const voice = section(md, 'Giọng')
    return {
      name: String(name).trim(),
      stem,
      file,
      appearance,
      outfit,
      voiceId: /voiceId:\s*([^\s#]+)/i.exec(voice)?.[1] ?? '',
      voiceSource: /source:\s*([a-z-]+)/i.exec(voice)?.[1] ?? '',
      ref: refExt ? { file: path.join(refDir, `ref.${refExt}`), mime: MIME[refExt] } : null,
    }
  }
  return null
}

/** Save an approved image as the character's reference (replacing the previous one). */
export function saveCharacterRef(projectDir, name, srcFile) {
  const stem = stems(name)[0]
  if (!stem) throw new TypeError('character name required')
  const ext = path.extname(srcFile).slice(1).toLowerCase()
  if (!REF_EXTS.includes(ext)) throw new TypeError(`ảnh tham chiếu phải là ${REF_EXTS.join('/')}`)
  const dir = path.join(projectDir, 'characters', stem)
  fs.mkdirSync(dir, { recursive: true })
  for (const e of REF_EXTS) fs.rmSync(path.join(dir, `ref.${e}`), { force: true })
  const dest = path.join(dir, `ref.${ext}`)
  fs.copyFileSync(srcFile, dest)
  return dest
}
