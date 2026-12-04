// Posting kit: caption, hashtags, credits and the manual checklist for TikTok.
// Only produced when the compliance check passes on the current video.
import fs from 'node:fs'
import path from 'node:path'
import { createAssets } from './assets.js'
import { checkCompliance } from './compliance.js'
import { parseFrontMatter } from './frontmatter.js'
import { openProject } from './project.js'
import { createProvenance } from './provenance.js'
import { readScript } from './script.js'
import { parseScript } from './shotlist.js'

const CAPTION_MAX = 2200 // TikTok caption limit (characters)
const BASE_TAGS = ['#phimngan', '#AI', '#nhanvatAI']

export function normalizeTag(t) {
  const s = String(t ?? '').trim().replace(/^#+/, '').replace(/[đĐ]/g, (c) => (c === 'đ' ? 'd' : 'D')).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}_]/gu, '')
  return s ? `#${s}` : ''
}

export function buildCaption({ caption, title, hook, tags = [] }) {
  const all = [...new Set([...BASE_TAGS, ...tags.map(normalizeTag)].filter(Boolean).map((t) => t))]
  const seen = new Set()
  const hashtags = all.filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
  const body = String(caption ?? '').trim() || [title, hook].filter(Boolean).join(' — ')
  let text = `${body}\n\n${hashtags.join(' ')}`
  if (text.length > CAPTION_MAX) text = `${body.slice(0, CAPTION_MAX - hashtags.join(' ').length - 3)}\n\n${hashtags.join(' ')}`
  return { text, hashtags }
}

export function buildChecklist({ hasMusic, sponsored }) {
  return [
    '# Checklist trước khi bấm Đăng',
    '',
    '- [ ] Bật nhãn **"Nội dung do AI tạo"** trong phần cài đặt bài đăng của TikTok (bắt buộc với video AI trông chân thực).',
    '- [ ] Video đăng là `out/video.mp4` (đã có nhãn "Nội dung tạo bởi AI" trên hình).',
    hasMusic
      ? '- [ ] Nhạc đã ghép trong video có nguồn và quyền thương mại rõ (xem credits.md). Không chồng thêm nhạc thịnh hành không thương mại.'
      : '- [ ] Thêm nhạc **chỉ từ Commercial Music Library** của TikTok (nhạc thịnh hành thường không dùng được khi kiếm tiền).',
    '- [ ] Tài khoản chính chủ, đã xác thực số điện thoại Việt Nam (Nghị định 147/2024).',
    '- [ ] Không có người thật, người nổi tiếng, thương hiệu hay nhân vật của phim/anime/game có sẵn.',
    sponsored
      ? '- [ ] Có quảng cáo/affiliate: bật **công khai nội dung quảng cáo / hợp tác thương hiệu** trên TikTok và ghi rõ trong caption.'
      : '- [ ] Nếu có gắn sản phẩm (TikTok Shop/affiliate) hoặc được trả tiền: bật công khai nội dung quảng cáo.',
    '- [ ] Giữ nguyên thư mục dự án (đặc biệt `provenance.jsonl`) làm bằng chứng quyền tác giả.',
    '',
    '> Plugin chỉ kiểm tra những gì nó biết (nguồn tài sản, license, nhãn, từ ngữ). Đây không phải tư vấn pháp lý; tự kiểm tra lại các điều khoản mới nhất của TikTok và công cụ AI.',
    '',
  ].join('\n')
}

export function buildCredits(assets) {
  const rows = assets.map((a) => `| ${a.id} | ${a.kind} | ${a.mock ? 'mock' : a.model ?? a.source ?? '?'} | ${a.license ?? (a.source === 'self-recorded' ? 'giọng tự thu' : '?')} | ${a.commercialUse === true ? 'có' : a.source === 'self-recorded' ? 'có (tự thu)' : 'không rõ'} |`)
  return ['# Nguồn tài sản', '', '| Tài sản | Loại | Model / nguồn | License | Thương mại |', '|---|---|---|---|---|', ...rows, ''].join('\n')
}

/**
 * @param {{ projectsRoot: string, project: string, caption?: string, tags?: string[], sponsored?: boolean,
 *           blockedTerms?: string[], secrets?: string[], now?: () => Date }} a
 */
export function publishPack({ projectsRoot, project: slug, caption, tags = [], sponsored = false, blockedTerms, secrets, now = () => new Date() }) {
  const check = checkCompliance({ projectsRoot, project: slug, blockedTerms, secrets, now })
  if (!check.ok) {
    const err = new Error(`Chưa đạt kiểm tra tuân thủ, không tạo gói đăng:\n- ${check.blockers.join('\n- ')}`)
    err.code = 'COMPLIANCE'
    err.check = check
    throw err
  }
  const project = openProject(projectsRoot, slug)
  const dir = project.dir
  const provenance = createProvenance(dir, { secrets, now })
  const script = readScript(dir, provenance).text
  const { meta } = parseFrontMatter(script)
  const hook = parseScript(script).shots[0]?.lines[0]?.text ?? ''
  const metaTags = Array.isArray(meta.tags) ? meta.tags : []
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'manifest.json'), 'utf8'))
  const store = createAssets(dir)
  const used = store.list().filter((a) => manifest.assetIds.includes(a.id))

  const cap = buildCaption({ caption, title: meta.title ?? project.title, hook, tags: [...metaTags, ...tags, ...(sponsored ? ['#quangcao'] : [])] })
  const pub = path.join(dir, 'publish')
  fs.mkdirSync(pub, { recursive: true })
  fs.writeFileSync(path.join(pub, 'caption.txt'), `${cap.text}\n`)
  fs.writeFileSync(path.join(pub, 'checklist.md'), buildChecklist({ hasMusic: manifest.hasMusic, sponsored }))
  fs.writeFileSync(path.join(pub, 'credits.md'), buildCredits(used))
  provenance.append({ type: 'publish-pack', author: caption ? 'human' : 'ai', video: manifest.outputs[0], hashtags: cap.hashtags })
  return {
    video: path.join(dir, manifest.outputs[0]),
    caption: cap.text,
    hashtags: cap.hashtags,
    files: ['publish/caption.txt', 'publish/checklist.md', 'publish/credits.md'],
    warnings: check.warnings,
    captionWrittenByUser: Boolean(caption),
  }
}
