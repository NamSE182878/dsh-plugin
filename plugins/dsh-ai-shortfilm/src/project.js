// A project is one folder per short film: ~/ShortFilms/<slug>/
import fs from 'node:fs'
import path from 'node:path'

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const SUBDIRS = ['characters', 'shots', 'audio/voice', 'audio/sfx', 'audio/music', 'out', 'publish', '.state']

/** "Cô gái & Mặt Trăng!" -> "co-gai-mat-trang" */
export function slugify(title) {
  const slug = String(title ?? '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  return slug
}

/** Throws unless `target` is strictly inside `base`. */
export function assertInside(base, target) {
  const rel = path.relative(path.resolve(base), path.resolve(target))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Outside project root: ${target}`)
  return path.resolve(target)
}

export function projectDir(root, slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw new TypeError(`Invalid project slug: ${slug}`)
  return assertInside(root, path.join(root, slug))
}

export function scriptTemplate(title) {
  return `---
title: ${title}
duration: 60
characters: []
---

<!-- Sửa trực tiếp file này. Mỗi cảnh là một khối "## Cảnh N". Kiểu: ảnh | clip | nói-trước-camera -->

## Cảnh 1
Hình: (mô tả khung hình dọc 9:16)
Nhân vật:
Lời thoại:
  Người dẫn: (câu mở đầu giữ chân người xem trong 2 giây đầu)
Âm thanh:
Kiểu: ảnh
`
}

/**
 * @param {{ root: string, title: string, now?: () => Date }} args
 */
export function initProject({ root, title, now = () => new Date() }) {
  const name = String(title ?? '').trim()
  if (!name) throw new TypeError('title is required')
  const base = slugify(name)
  if (!base) throw new TypeError('title must contain letters or digits')
  fs.mkdirSync(root, { recursive: true })
  let slug = base
  for (let i = 2; fs.existsSync(path.join(root, slug)); i++) slug = `${base}-${i}`
  const dir = projectDir(root, slug)
  for (const sub of SUBDIRS) fs.mkdirSync(path.join(dir, sub), { recursive: true })
  const meta = { title: name, slug, createdAt: now().toISOString(), version: 1 }
  fs.writeFileSync(path.join(dir, 'project.json'), `${JSON.stringify(meta, null, 2)}\n`)
  fs.writeFileSync(path.join(dir, 'script.md'), scriptTemplate(name))
  return { ...meta, dir }
}

export function listProjects(root) {
  if (!fs.existsSync(root)) return []
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && SLUG.test(d.name) && fs.existsSync(path.join(root, d.name, 'project.json')))
    .map((d) => {
      try { return { ...JSON.parse(fs.readFileSync(path.join(root, d.name, 'project.json'), 'utf8')), dir: path.join(root, d.name) } }
      catch { return { slug: d.name, title: d.name, dir: path.join(root, d.name), broken: true } }
    })
}

export function openProject(root, slug) {
  const dir = projectDir(root, slug)
  const metaFile = path.join(dir, 'project.json')
  if (!fs.existsSync(metaFile)) throw new Error(`Project not found: ${slug}`)
  return { ...JSON.parse(fs.readFileSync(metaFile, 'utf8')), dir }
}
