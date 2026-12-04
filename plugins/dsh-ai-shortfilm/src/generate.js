// Image and clip generation for a scene (or a character reference), through fal or the free mock.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { cacheKeyOf, createAssets } from './assets.js'
import { readCharacter } from './characters.js'
import { checkBudget, createLedger, estimate, formatUsd, licenseFor } from './cost.js'
import { EXT_FOR, imageInfo } from './imageinfo.js'
import { createProvenance } from './provenance.js'
import { createFalClient, toDataUri } from './providers/fal.js'
import { createMockProvider, MOCK_INFO } from './providers/mock.js'
import { openProject } from './project.js'
import { readScript } from './script.js'
import { parseScript } from './shotlist.js'

export const PROVIDERS = ['fal', 'mock']
export const DEFAULT_MODELS = Object.freeze({ image: 'fal-ai/flux/schnell', imageRef: 'fal-ai/flux-pro/kontext', video: null })
const CONFIRM = 'Tạo'
const CANCEL = 'Huỷ'
const MAX_REF_BYTES = 8 * 1024 * 1024
const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)
const randomSeed = () => crypto.randomInt(1, 2 ** 31 - 1)

/** "<fixed appearance>. Outfit: <...>" for every known character in the shot. */
export function characterPrompt(chars) {
  return chars.filter((c) => c?.appearance || c?.outfit)
    .map((c) => `${c.name}: ${[c.appearance, c.outfit && `Outfit: ${c.outfit}`].filter(Boolean).join('. ')}`)
    .join(' ')
}

export function buildImagePrompt({ visual, chars = [], extra = '' }) {
  return [visual, characterPrompt(chars), extra, 'Vertical 9:16 frame, cinematic lighting, no text, no logos, no watermark.']
    .map((s) => String(s ?? '').trim()).filter(Boolean).join(' ')
}

/**
 * @param {{ projectsRoot: string, userQuestions?: any, secrets?: string[], now?: () => Date,
 *   fal?: { key?: string, models?: object, prices?: object, licenses?: object, videoSeconds?: number, videoParams?: object },
 *   maxCostPerVideoUsd?: number | null, falClientFactory?: (opts: object) => any }} deps
 */
export function createGenerator({ projectsRoot, userQuestions, secrets = [], now = () => new Date(), fal = {}, maxCostPerVideoUsd = 5, falClientFactory = createFalClient }) {
  const models = { ...DEFAULT_MODELS, ...(fal.models ?? {}) }
  const mock = createMockProvider()

  function load(slug) {
    const project = openProject(projectsRoot, slug)
    return {
      project,
      provenance: createProvenance(project.dir, { secrets, now }),
      assets: createAssets(project.dir, { now }),
      ledger: createLedger(project.dir),
    }
  }

  function sceneOf(ctx, sceneIndex) {
    const { shots } = parseScript(readScript(ctx.project.dir, ctx.provenance).text)
    const shot = shots.find((s) => s.index === Number(sceneIndex))
    if (!shot) throw new Error(`Không có Cảnh ${sceneIndex} trong script.md`)
    return shot
  }

  async function confirmSpend(exec, { what, endpoint, usd, basis, spent }) {
    if (!userQuestions?.ask) throw new Error('Không có dịch vụ hỏi người dùng; từ chối tiêu tiền khi chưa được xác nhận')
    const limit = maxCostPerVideoUsd == null ? 'không giới hạn' : formatUsd(maxCostPerVideoUsd)
    const reply = await userQuestions.ask({
      agent: exec.agent, signal: exec.signal, wait: { callId: exec.callId },
      questions: [{
        id: 'spend',
        question: `${what} bằng ${endpoint}? Ước tính ~${formatUsd(usd)}`,
        detail: `Cách tính: ${basis}. Dự án đã dùng ${formatUsd(spent)} / giới hạn ${limit}. Tiền trừ vào tài khoản fal của bạn.`,
        options: [{ label: CONFIRM }, { label: CANCEL }],
        multiSelect: false,
      }],
    })
    const a = Array.isArray(reply?.answers) ? reply.answers.find((x) => x?.id === 'spend') : null
    return Array.isArray(a?.selected) && a.selected.length === 1 && a.selected[0] === CONFIRM
  }

  /** Shared path: cache -> (mock | confirm + fal) -> save asset + ledger + provenance. */
  async function produce(ctx, exec, job) {
    const { kind, sceneIndex, character, provider, endpoint, input, cacheInput, est, what, prompt, toFile } = job
    const cacheKey = cacheKeyOf({ kind, provider, endpoint: provider === 'mock' ? 'mock' : endpoint, ...cacheInput })
    if (!job.regenerate) {
      const hit = ctx.assets.findCached(cacheKey)
      if (hit) return { status: 'cached', asset: hit, costUsd: 0 }
    }
    exec.signal?.throwIfAborted?.()

    if (provider === 'mock') {
      const out = await job.mockMake()
      const asset = ctx.assets.add({ kind, sceneIndex, character, data: out.data, ext: out.ext, ...MOCK_INFO, prompt, cacheKey, costUsd: 0, ...(out.still ? { still: true } : {}) })
      ctx.provenance.append({ type: 'generate', author: 'ai', kind, assetId: asset.id, provider: 'mock', sceneIndex, character, prompt })
      return { status: 'created', asset, costUsd: 0 }
    }

    if (!endpoint) throw new Error(`Chưa cấu hình model fal cho ${kind}. Đặt fal.models.${kind === 'clip' ? 'video' : 'image'} trong cấu hình plugin (chọn sau khi thử ở bước 0b).`)
    if (!est.known) throw new Error(`Không ước tính được chi phí: ${est.basis}`)
    const spent = ctx.ledger.spent()
    checkBudget({ spent, next: est.usd, limit: maxCostPerVideoUsd })
    if (job.approvedUsd === undefined) {
      if (!await confirmSpend(exec, { what, endpoint, usd: est.usd, basis: est.basis, spent })) return { status: 'cancelled', asset: null, costUsd: 0 }
    } else if (job.approvedUsd === null || !(est.usd <= job.approvedUsd + 1e-9)) {
      // Caller (the Storyboard page) asks the user itself: return the estimate, spend nothing.
      return { status: 'needs-confirmation', asset: null, costUsd: 0, estimate: { usd: est.usd, basis: est.basis, what, endpoint, spentUsd: spent, limitUsd: maxCostPerVideoUsd } }
    }
    exec.signal?.throwIfAborted?.()

    const client = falClientFactory({ key: fal.key })
    const { requestId, output } = await client.run(endpoint, input, { signal: exec.signal })
    const file = await toFile(output, client, exec)
    const lic = licenseFor(endpoint, fal.licenses)
    const asset = ctx.assets.add({
      kind, sceneIndex, character, data: file.data, ext: file.ext,
      provider: 'fal', model: endpoint, license: lic.license, commercialUse: lic.commercialUse,
      prompt, seed: output?.seed ?? input.seed ?? null, requestId, cacheKey, costUsd: est.usd,
      ...(file.width ? { width: file.width, height: file.height } : {}),
    })
    ctx.ledger.add({ ts: now().toISOString(), endpoint, usd: est.usd, requestId, assetId: asset.id, estimated: true })
    ctx.provenance.append({ type: 'generate', author: 'ai', kind, assetId: asset.id, provider: 'fal', model: endpoint, sceneIndex, character, prompt, requestId, costUsd: est.usd })
    return { status: 'created', asset, costUsd: est.usd }
  }

  async function downloadImage(output, client, exec) {
    const url = output?.images?.[0]?.url
    if (!url) throw new Error('fal không trả về ảnh nào (có thể bị bộ lọc an toàn chặn)')
    if (output?.has_nsfw_concepts?.[0]) throw new Error('fal đánh dấu ảnh không an toàn; hãy sửa prompt')
    const { data } = await client.download(url, { signal: exec.signal })
    const info = imageInfo(data)
    if (!info) throw new Error('File fal trả về không phải ảnh PNG/JPEG/WebP')
    return { data, ext: EXT_FOR[info.format], width: info.width, height: info.height }
  }

  /**
   * @param {{ project: string, scene?: number, character?: string, provider?: 'fal'|'mock', prompt?: string,
   *           useReference?: boolean, regenerate?: boolean }} args
   */
  async function generateImage(args, exec, { approvedUsd } = {}) {
    const provider = args?.provider ?? 'fal'
    if (!PROVIDERS.includes(provider)) throw new TypeError(`provider phải là ${PROVIDERS.join(' | ')}`)
    const hasScene = args?.scene != null
    if (hasScene === Boolean(args?.character)) throw new TypeError('Truyền đúng một trong hai: scene (ảnh cảnh) hoặc character (ảnh tham chiếu nhân vật)')
    const ctx = load(args.project)

    let visual; let chars = []; let sceneIndex = 0
    if (hasScene) {
      const shot = sceneOf(ctx, args.scene)
      sceneIndex = shot.index
      visual = shot.image
      chars = shot.characters.map((n) => readCharacter(ctx.project.dir, n) ?? { name: n })
    } else {
      const c = readCharacter(ctx.project.dir, args.character) ?? { name: args.character }
      chars = [c]
      visual = `Character reference sheet of ${c.name}, full body, neutral pose, plain light background`
    }
    if (!args?.prompt && !visual) throw new Error(`Cảnh ${sceneIndex} chưa có mô tả "Hình:"`)
    const prompt = buildImagePrompt({ visual: args?.prompt || visual, chars: args?.prompt ? [] : chars })

    const ref = hasScene && args?.useReference !== false ? chars.find((c) => c.ref)?.ref : null
    let refData = null
    if (ref) {
      refData = fs.readFileSync(ref.file)
      if (refData.length > MAX_REF_BYTES) throw new Error(`Ảnh tham chiếu quá lớn (${Math.round(refData.length / 1e6)} MB > 8 MB)`)
    }
    const endpoint = ref ? models.imageRef : models.image
    const seed = args?.regenerate ? randomSeed() : undefined
    const input = ref
      ? { prompt, image_url: toDataUri(refData, ref.mime), aspect_ratio: '9:16', num_images: 1, output_format: 'png', ...(seed ? { seed } : {}) }
      : { prompt, image_size: { width: 1080, height: 1920 }, num_images: 1, output_format: 'png', ...(seed ? { seed } : {}) }
    const cacheInput = { prompt, ref: refData ? sha(refData) : null, seed: seed ?? null }

    const r = await produce(ctx, exec, {
      kind: 'image', sceneIndex, character: hasScene ? undefined : chars[0].name, provider, endpoint, input, cacheInput,
      regenerate: args?.regenerate, prompt, approvedUsd,
      what: hasScene ? `Tạo ảnh Cảnh ${sceneIndex}` : `Tạo ảnh tham chiếu nhân vật ${chars[0].name}`,
      est: estimate({ endpoint, width: 1080, height: 1920, prices: fal.prices }),
      mockMake: () => mock.image({ sceneIndex }),
      toFile: downloadImage,
    })
    return { ...r, usedReference: Boolean(ref), model: provider === 'mock' ? 'mock' : endpoint, spentUsd: ctx.ledger.spent() }
  }

  /** @param {{ project: string, scene: number, provider?: 'fal'|'mock', prompt?: string, regenerate?: boolean }} args */
  async function generateClip(args, exec, { approvedUsd } = {}) {
    const provider = args?.provider ?? 'fal'
    if (!PROVIDERS.includes(provider)) throw new TypeError(`provider phải là ${PROVIDERS.join(' | ')}`)
    const ctx = load(args.project)
    const shot = sceneOf(ctx, args?.scene)
    const still = ctx.assets.approved('image', shot.index)
    if (!still) throw new Error(`Cảnh ${shot.index} chưa có ảnh được duyệt. Tạo ảnh và duyệt (namse_film_review) trước khi tạo clip.`)
    const stillData = fs.readFileSync(ctx.assets.path(still))
    const info = imageInfo(stillData)
    const endpoint = models.video
    const seconds = fal.videoSeconds ?? 5
    const prompt = String(args?.prompt || `${shot.image}. Subtle natural motion, steady camera.`).trim()
    const seed = args?.regenerate ? randomSeed() : undefined
    const input = { prompt, image_url: toDataUri(stillData, `image/${info?.format ?? 'png'}`), ...(fal.videoParams ?? {}), ...(seed ? { seed } : {}) }

    const r = await produce(ctx, exec, {
      kind: 'clip', sceneIndex: shot.index, provider, endpoint, input,
      cacheInput: { prompt, still: sha(stillData), params: fal.videoParams ?? {}, seed: seed ?? null },
      regenerate: args?.regenerate, prompt, approvedUsd,
      what: `Tạo clip ${seconds}s cho Cảnh ${shot.index}`,
      est: estimate({ endpoint, seconds, prices: fal.prices }),
      mockMake: async () => ({ data: stillData, ext: EXT_FOR[info?.format] ?? 'png', still: true }),
      toFile: async (output, client, ex) => {
        const v = output?.video ?? output?.videos?.[0]
        if (!v?.url) throw new Error('fal không trả về video')
        const { data, contentType } = await client.download(v.url, { signal: ex.signal })
        const ext = VIDEO_EXT[(v.content_type || contentType || '').split(';')[0]] ?? 'mp4'
        return { data, ext }
      },
    })
    return { ...r, model: provider === 'mock' ? 'mock' : endpoint, spentUsd: ctx.ledger.spent() }
  }

  return { generateImage, generateClip, load }
}
