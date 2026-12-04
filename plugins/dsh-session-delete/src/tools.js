import fs from 'node:fs'
import path from 'node:path'
import { scan, SESSION_ID } from './scan.js'
import { assertInside, moveToRecycleBin } from './trash.js'

const CONFIRM = 'Chuyển vào Recycle Bin'
const CANCEL = 'Huỷ'
const MAX_IDS = 50

const mb = (n) => `${(n / 1048576).toFixed(2)} MB`
const text = (t) => [{ type: 'text', text: t }]

function activeSessionId(exec) {
  const s = exec?.agent?.session
  if (typeof s === 'string') return s
  return typeof s?.id === 'string' ? s.id : null
}

function renderScan(_args, r) {
  const lines = [`Tổng ${r.totals.sessions} session, có thể dọn ${r.totals.deletable} (${mb(r.totals.deletableBytes)}).`, '']
  for (const s of r.sessions) {
    const mark = s.deletable ? '🗑' : '·'
    lines.push(`${mark} ${s.id} | ${s.category} | ${s.title} | ${mb(s.bytes)} | ${s.lastModified.slice(0, 10)}${s.reason ? ` | ${s.reason}` : ''}`)
  }
  const projects = r.leftoverProjects.filter((p) => p.exists)
  if (projects.length) {
    lines.push('', 'Thư mục dự án của workspace đã gỡ vẫn còn trên ổ (plugin KHÔNG xoá, tự xoá nếu muốn):')
    for (const p of projects) lines.push(`- ${p.path}`)
  }
  return text(lines.join('\n'))
}

function renderTrash(_args, r) {
  const lines = [`Trạng thái: ${r.status}.`]
  for (const x of r.results) lines.push(`- ${x.id}: ${x.ok ? 'đã chuyển vào Recycle Bin' : `bỏ qua (${x.reason})`}`)
  if (r.results.some((x) => x.ok)) lines.push('', 'Khởi động lại DeepSeek Harness để danh sách chat cập nhật.')
  return text(lines.join('\n'))
}

const sessionSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' }, title: { type: 'string' }, category: { type: 'string' },
    deletable: { type: 'boolean' }, bytes: { type: 'integer' }, lastModified: { type: 'string' },
  },
  required: ['id', 'category', 'deletable'],
}

/**
 * @param {{ root: string, userQuestions?: any, trash?: typeof moveToRecycleBin, now?: () => number }} deps
 */
export function createTools({ root, userQuestions, trash = moveToRecycleBin, now = Date.now }) {
  const scanTool = {
    name: 'namse_session_scan',
    description: 'Chỉ đọc. Liệt kê các session (đoạn chat) DeepSeek Harness còn lưu trên ổ đĩa (~/.dsh/sessions), phân loại archived / ungrouped (workspace đã gỡ) / blank / subagent / in-workspace, kèm dung lượng và cho biết cái nào có thể dọn. Không xoá gì.',
    parameters: {
      type: 'object',
      properties: { olderThanDays: { type: 'number', description: 'Chỉ đánh dấu có thể dọn những session cũ hơn N ngày' } },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          sessions: { type: 'array', items: sessionSchema },
          leftoverProjects: { type: 'array', items: { type: 'object' } },
          totals: { type: 'object' },
        },
        required: ['sessions', 'totals'],
      },
      render: renderScan,
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      return scan({ root, now: now(), olderThanDays: args?.olderThanDays, activeSessionId: activeSessionId(exec) })
    },
  }

  const trashTool = {
    name: 'namse_session_trash',
    description: 'Chuyển các session đã chọn (theo id lấy từ namse_session_scan) vào Recycle Bin của Windows: thư mục transcript và file cache của session. Luôn quét lại để kiểm tra, rồi hỏi người dùng xác nhận trước khi làm. Không bao giờ xoá thư mục dự án và không sửa workspace.json.',
    parameters: {
      type: 'object',
      properties: { sessionIds: { type: 'array', items: { type: 'string' }, description: 'Id session cần dọn (tối đa 50)' } },
      required: ['sessionIds'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { status: { type: 'string' }, results: { type: 'array', items: { type: 'object' } } },
        required: ['status', 'results'],
      },
      render: renderTrash,
    },
    async execute(args, exec) {
      const ids = args?.sessionIds
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS || !ids.every((x) => typeof x === 'string' && SESSION_ID.test(x))) {
        throw new TypeError(`sessionIds must be 1-${MAX_IDS} session ids`)
      }
      if (!userQuestions?.ask) throw new Error('User confirmation service unavailable; refusing to delete')
      exec.signal.throwIfAborted()

      const report = scan({ root, now: now(), activeSessionId: activeSessionId(exec) })
      const byId = new Map(report.sessions.map((s) => [s.id, s]))
      const results = []
      const picked = []
      for (const id of new Set(ids)) {
        const s = byId.get(id)
        if (!s) results.push({ id, ok: false, reason: 'không tìm thấy' })
        else if (!s.deletable) results.push({ id, ok: false, reason: s.reason ?? `loại ${s.category} không được dọn` })
        else picked.push(s)
      }
      if (!picked.length) return { status: 'nothing-to-do', results }

      const detail = picked.map((s) => `- ${s.title} [${s.category}] ${mb(s.bytes)}\n  ${s.dir}`).join('\n')
      const reply = await userQuestions.ask({
        agent: exec.agent, signal: exec.signal, wait: { callId: exec.callId },
        questions: [{
          id: 'confirm',
          question: `Chuyển ${picked.length} session vào Recycle Bin?`,
          detail: `${detail}\n\nCó thể khôi phục từ Recycle Bin. Thư mục dự án không bị đụng tới.`,
          options: [{ label: CONFIRM }, { label: CANCEL }],
          multiSelect: false,
        }],
      })
      exec.signal.throwIfAborted()
      const answer = Array.isArray(reply?.answers) ? reply.answers.find((a) => a?.id === 'confirm') : null
      if (!(Array.isArray(answer?.selected) && answer.selected.length === 1 && answer.selected[0] === CONFIRM)) {
        return { status: 'cancelled', results: [...results, ...picked.map((s) => ({ id: s.id, ok: false, reason: 'người dùng huỷ' }))] }
      }

      const sessionsDir = path.join(root, 'sessions')
      const cacheDir = path.join(root, 'storages', 'session_projcache', 'sessions')
      for (const s of picked) {
        try {
          const targets = [assertInside(sessionsDir, s.dir)]
          if (s.cacheFile) targets.push(assertInside(cacheDir, s.cacheFile))
          const out = await trash(targets, { signal: exec.signal })
          const failed = out.filter((o) => !o.ok)
          if (failed.length) results.push({ id: s.id, ok: false, reason: failed.map((f) => f.error).join('; ') })
          else {
            results.push({ id: s.id, ok: true })
            // Remove the now-empty per-workspace group folder (rmdir fails safely if not empty).
            const group = path.dirname(s.dir)
            try { if (fs.readdirSync(group).length === 0) fs.rmdirSync(group) } catch { /* keep */ }
          }
        } catch (err) {
          results.push({ id: s.id, ok: false, reason: err.message })
        }
      }
      return { status: results.some((r) => r.ok) ? 'done' : 'failed', results }
    },
  }

  return [scanTool, trashTool]
}
