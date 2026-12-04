// Pre-publish gate. Blockers stop publish_pack; warnings are shown but do not block.
// This checks what the plugin can know (sources, licences, labels, wording). It is not legal advice.
import fs from 'node:fs'
import path from 'node:path'
import { createAssets } from './assets.js'
import { openProject } from './project.js'
import { createProvenance } from './provenance.js'
import { readScript } from './script.js'
import { AI_LABEL } from './subtitles.js'

/** Phrases that often mean "copy a real person / existing IP". Warnings only: context decides. */
export const RISKY_PHRASES = ['phong cách của', 'giống hệt', 'trông như', 'nhái', 'in the style of', 'lookalike', 'look-alike', 'deepfake', 'face swap', 'logo', 'voice clone', 'clone giọng']

export const fold = (s) => String(s ?? '').replace(/[đĐ]/g, 'd').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Whole-word, case- and accent-insensitive search. Returns the matched terms. */
export function findTerms(text, terms) {
  const hay = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  return terms.filter((t) => {
    const needle = fold(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    return needle && hay.includes(` ${needle} `)
  })
}

function textSources(dir, assets) {
  const out = [{ where: 'script.md', text: fs.readFileSync(path.join(dir, 'script.md'), 'utf8') }]
  const chars = path.join(dir, 'characters')
  if (fs.existsSync(chars)) {
    for (const f of fs.readdirSync(chars)) if (f.endsWith('.md')) out.push({ where: `characters/${f}`, text: fs.readFileSync(path.join(chars, f), 'utf8') })
  }
  for (const a of assets) if (a.prompt) out.push({ where: `prompt ${a.id}`, text: a.prompt })
  return out
}

function assetProblems(a) {
  const name = `${a.id} (${a.kind}${a.character ? ` ${a.character}` : a.sceneIndex != null ? ` Cảnh ${a.sceneIndex}` : ''})`
  if (a.mock) return [`${name}: là tài sản mock (chạy thử), thay bằng tài sản thật`]
  if (a.status !== 'approved') return [`${name}: hiện không còn được duyệt (${a.status}); dựng lại video`]
  if (a.kind === 'voice') {
    if (a.cloned) return [`${name}: giọng clone/nhái bị cấm`]
    if (a.source === 'self-recorded') return a.confirmedOwnVoice ? [] : [`${name}: giọng tự thu chưa được xác nhận là giọng của chính người dùng`]
    if (!a.voiceId) return [`${name}: không có voiceId preset (chỉ cho phép voice preset hoặc giọng tự thu)`]
  }
  if (a.kind === 'music' && !a.source && !a.model) return [`${name}: nhạc không rõ nguồn`]
  if (!a.provider && !a.source) return [`${name}: không rõ nguồn gốc`]
  if (a.commercialUse === false) return [`${name}: ${a.model ?? a.source} không cho phép dùng thương mại`]
  if (a.commercialUse !== true && a.source !== 'self-recorded') return [`${name}: chưa rõ quyền dùng thương mại của ${a.model ?? a.source ?? 'nguồn này'} (khai báo trong fal.licenses nếu bạn đã kiểm tra)`]
  return []
}

/**
 * @param {{ projectsRoot: string, project: string, blockedTerms?: string[], secrets?: string[], now?: () => Date }} a
 * @returns {{ ok: boolean, blockers: string[], warnings: string[], checkedAt: string, manifestCreatedAt: string | null }}
 */
export function checkCompliance({ projectsRoot, project: slug, blockedTerms = [], secrets = [], now = () => new Date() }) {
  const project = openProject(projectsRoot, slug)
  const dir = project.dir
  const provenance = createProvenance(dir, { secrets, now })
  const store = createAssets(dir)
  const blockers = []; const warnings = []

  const manifestFile = path.join(dir, 'out', 'manifest.json')
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : null
  if (!manifest) blockers.push('Chưa dựng video (namse_film_assemble)')
  const all = store.list()
  const byId = new Map(all.map((a) => [a.id, a]))
  const used = (manifest?.assetIds ?? []).map((id) => byId.get(id) ?? { id, kind: '?', missing: true })

  if (manifest) {
    if (manifest.draft || manifest.missing?.length) blockers.push('Video là bản nháp (còn thiếu ảnh/giọng); dựng bản chính')
    for (const o of manifest.outputs ?? []) if (!fs.existsSync(path.join(dir, o))) blockers.push(`Không thấy file ${o}; dựng lại`)
    if (manifest.aiLabel !== AI_LABEL) blockers.push('Video không có nhãn "Nội dung tạo bởi AI"')
    const subs = path.join(dir, 'out', 'subs.ass')
    if (!fs.existsSync(subs) || !fs.readFileSync(subs, 'utf8').includes(AI_LABEL)) blockers.push('File phụ đề không chứa nhãn AI; dựng lại')
    const script = readScript(dir, provenance)
    if (manifest.scriptHash && manifest.scriptHash !== script.hash) blockers.push('script.md đã thay đổi sau lần dựng; dựng lại để video khớp kịch bản')
    if (!manifest.hasMusic) warnings.push('Chưa có nhạc nền: khi đăng, chỉ chọn nhạc trong Commercial Music Library của TikTok')
  }

  for (const a of used) {
    if (a.missing) { blockers.push(`${a.id}: tài sản đã dùng không còn trong assets.json`); continue }
    blockers.push(...assetProblems(a))
  }

  const texts = textSources(dir, used.filter((a) => !a.missing))
  const userTerms = blockedTerms.filter((t) => typeof t === 'string' && t.trim())
  for (const { where, text } of texts) {
    const hits = findTerms(text, userTerms)
    if (hits.length) blockers.push(`${where}: có từ bị cấm (${hits.join(', ')}) — người thật, thương hiệu hoặc IP có sẵn`)
    const risky = findTerms(text, RISKY_PHRASES)
    if (risky.length) warnings.push(`${where}: có cụm dễ gây hiểu là sao chép (${risky.join(', ')}); kiểm tra lại cho chắc là nội dung gốc`)
  }

  const human = provenance.read().filter((e) => e.author === 'human')
  if (!human.some((e) => e.type === 'script-edit' || (e.type === 'script-write' && e.author === 'human'))) {
    warnings.push('Chưa ghi nhận lần nào bạn tự sửa kịch bản: bằng chứng đóng góp sáng tạo của con người còn yếu (Luật SHTT sửa đổi 2025)')
  }
  if (!human.some((e) => e.type === 'review')) warnings.push('Chưa có lần duyệt tài sản nào do bạn quyết định')

  const result = {
    ok: blockers.length === 0,
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    checkedAt: now().toISOString(),
    manifestCreatedAt: manifest?.createdAt ?? null,
  }
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'out', 'compliance.json'), `${JSON.stringify(result, null, 2)}\n`)
  provenance.append({ type: 'compliance-check', author: 'ai', ok: result.ok, blockers: result.blockers.length, warnings: result.warnings.length })
  return result
}
