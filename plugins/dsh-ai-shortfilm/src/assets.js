// assets.json: every generated or user-supplied file of a project, with where it came from.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const ASSET_KINDS = ['image', 'clip', 'voice', 'sfx', 'music']
export const ASSET_STATUS = ['pending', 'approved', 'rejected']

export const cacheKeyOf = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 24)

export function createAssets(projectDir, { now = () => new Date() } = {}) {
  const file = path.join(projectDir, 'assets.json')
  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] } }
  const save = (all) => fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`)

  return {
    file,
    list: load,
    get: (id) => load().find((a) => a.id === id) ?? null,
    /** A previous result with the same cache key whose file still exists. */
    findCached(cacheKey) {
      return load().find((a) => a.cacheKey === cacheKey && a.status !== 'rejected' && fs.existsSync(path.join(projectDir, a.file))) ?? null
    },
    /** Write the file under shots/scene-NN/ and record it. */
    add({ kind, sceneIndex, data, ext, ...meta }) {
      if (!ASSET_KINDS.includes(kind)) throw new TypeError(`bad asset kind ${kind}`)
      if (!/^[a-z0-9]{2,5}$/.test(ext)) throw new TypeError(`bad extension ${ext}`)
      const id = `${kind}-${crypto.randomBytes(4).toString('hex')}`
      const folder = kind === 'image' || kind === 'clip'
        ? path.join('shots', `scene-${String(sceneIndex).padStart(2, '0')}`)
        : path.join('audio', kind === 'voice' ? 'voice' : kind)
      fs.mkdirSync(path.join(projectDir, folder), { recursive: true })
      const rel = path.join(folder, `${id}.${ext}`).split(path.sep).join('/')
      fs.writeFileSync(path.join(projectDir, rel), data)
      const asset = { id, kind, sceneIndex, file: rel, status: 'pending', createdAt: now().toISOString(), ...meta }
      const all = load(); all.push(asset); save(all)
      return asset
    },
    update(id, patch) {
      const all = load()
      const i = all.findIndex((a) => a.id === id)
      if (i < 0) throw new Error(`Không tìm thấy tài sản ${id}`)
      all[i] = { ...all[i], ...patch, id }
      save(all)
      return all[i]
    },
    /** The approved asset of a kind for a scene (latest wins). */
    approved(kind, sceneIndex) {
      return load().filter((a) => a.kind === kind && !a.character && a.sceneIndex === sceneIndex && a.status === 'approved').at(-1) ?? null
    },
    path: (asset) => path.join(projectDir, asset.file),
  }
}
