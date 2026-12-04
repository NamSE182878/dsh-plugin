// Technical check of an asset, then the user's decision (approve / regenerate / edit prompt / reject).
import fs from 'node:fs'
import { saveCharacterRef } from './characters.js'
import { imageInfo } from './imageinfo.js'

export const DECISIONS = { approve: 'Đồng ý', regenerate: 'Tạo lại', edit: 'Sửa prompt', reject: 'Bỏ' }
const MIN_HEIGHT = 1024
const RATIO = 9 / 16

/** @returns {{ ok: boolean, problems: string[], info: object | null }} */
export function technicalCheck(file, asset) {
  const problems = []
  if (!fs.existsSync(file)) return { ok: false, problems: ['file không tồn tại'], info: null }
  const data = fs.readFileSync(file)
  if (!data.length) return { ok: false, problems: ['file rỗng'], info: null }
  if (asset.kind === 'image' || (asset.kind === 'clip' && asset.still)) {
    const info = imageInfo(data)
    if (!info) return { ok: false, problems: ['không đọc được kích thước ảnh'], info: null }
    const ratio = info.width / info.height
    if (Math.abs(ratio - RATIO) / RATIO > 0.03) problems.push(`tỉ lệ ${info.width}×${info.height} không phải 9:16`)
    if (info.height < MIN_HEIGHT) problems.push(`độ phân giải thấp (cao ${info.height}px < ${MIN_HEIGHT}px)`)
    return { ok: problems.length === 0, problems, info }
  }
  // Video/audio details need ffprobe (added with the assemble step).
  return { ok: true, problems, info: { bytes: data.length, unchecked: true } }
}

/**
 * @param {{ assets: any, provenance: any, projectDir: string, asset: any, decision?: string, note?: string,
 *           userQuestions?: any, exec: any }} a
 */
export async function reviewAsset({ assets, provenance, projectDir, asset, decision, note, userQuestions, exec }) {
  const file = assets.path(asset)
  const check = technicalCheck(file, asset)
  let choice = decision
  if (!choice) {
    if (!userQuestions?.ask) throw new Error('Không có dịch vụ hỏi người dùng; truyền decision nếu người dùng đã trả lời trong chat')
    const label = asset.character ? `ảnh tham chiếu ${asset.character}` : `${asset.kind} Cảnh ${asset.sceneIndex}`
    const reply = await userQuestions.ask({
      agent: exec.agent, signal: exec.signal, wait: { callId: exec.callId },
      questions: [{
        id: 'review',
        question: `Duyệt ${label}?`,
        detail: [`File: ${file}`, asset.mock ? 'Đây là bản mock (chạy thử), không đăng được.' : `Model: ${asset.model}`,
          check.problems.length ? `Cảnh báo kỹ thuật: ${check.problems.join('; ')}` : 'Kiểm tra kỹ thuật: đạt',
          asset.prompt ? `Prompt: ${asset.prompt}` : ''].filter(Boolean).join('\n'),
        options: Object.values(DECISIONS).map((l) => ({ label: l })),
        multiSelect: false,
      }],
    })
    const sel = reply?.answers?.find?.((x) => x?.id === 'review')?.selected?.[0]
    choice = Object.keys(DECISIONS).find((k) => DECISIONS[k] === sel)
    if (!choice) return { status: 'no-answer', asset, check }
  }
  if (!DECISIONS[choice]) throw new TypeError(`decision phải là ${Object.keys(DECISIONS).join(' | ')}`)

  const status = choice === 'approve' ? 'approved' : 'rejected'
  const updated = assets.update(asset.id, { status, reviewedAt: new Date().toISOString(), decision: choice, ...(note ? { reviewNote: note } : {}) })
  let refFile = null
  if (status === 'approved') {
    // Only one approved asset per scene and kind: the newest approval wins.
    for (const other of assets.list()) {
      if (other.id !== asset.id && other.kind === asset.kind && other.status === 'approved' &&
          (asset.character ? other.character === asset.character : (!other.character && other.sceneIndex === asset.sceneIndex))) {
        assets.update(other.id, { status: 'rejected', decision: 'superseded' })
      }
    }
    if (asset.character && asset.kind === 'image') refFile = saveCharacterRef(projectDir, asset.character, file)
  }
  provenance.append({ type: 'review', author: 'human', assetId: asset.id, decision: choice, ...(note ? { note } : {}), technical: check.problems })
  const next = { approve: 'done', regenerate: 'call generate again with regenerate: true', edit: 'ask the user for the new prompt, then generate with prompt', reject: 'done' }[choice]
  return { status, decision: choice, asset: updated, check, refFile, next }
}
