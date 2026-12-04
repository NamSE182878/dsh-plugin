import path from 'node:path'
import { initProject, listProjects, openProject } from './project.js'
import { createProvenance } from './provenance.js'
import { readScript, writeScript } from './script.js'
import { parseScript } from './shotlist.js'
import { formatUsd } from './cost.js'
import { createGenerator, PROVIDERS } from './generate.js'
import { DECISIONS, reviewAsset } from './review.js'
import { createRenderer } from './render.js'
import { checkCompliance } from './compliance.js'
import { publishPack } from './publish.js'

const text = (t) => [{ type: 'text', text: t }]
const projectParam = { project: { type: 'string', description: 'Slug của dự án (lấy từ namse_film_project_list hoặc namse_film_project_init)' } }
const KIND_LABEL = { image: 'ảnh', clip: 'clip', talking: 'nói-trước-camera' }

/**
 * @param {{ projectsRoot: string, secrets?: string[], now?: () => Date, userQuestions?: any,
 *           fal?: object, maxCostPerVideoUsd?: number | null, falClientFactory?: Function }} deps
 */
export function createTools({ projectsRoot, secrets = [], now = () => new Date(), userQuestions, fal = {}, maxCostPerVideoUsd = 5, falClientFactory, ffmpeg = {}, blockedTerms = [] }) {
  const gen = createGenerator({ projectsRoot, userQuestions, secrets, now, fal, maxCostPerVideoUsd, ...(falClientFactory ? { falClientFactory } : {}) })
  const renderer = createRenderer({ projectsRoot, secrets, now, ffmpegPath: ffmpeg.path || 'ffmpeg', run: ffmpeg.run, probe: ffmpeg.probe })
  const open = (slug) => {
    const project = openProject(projectsRoot, slug)
    return { project, provenance: createProvenance(project.dir, { secrets, now }) }
  }

  const projectInit = {
    name: 'namse_film_project_init',
    description: 'Tạo một dự án phim ngắn mới (thư mục riêng gồm script.md mẫu, characters/, shots/, audio/, out/, provenance.jsonl). Trả về slug để dùng cho các tool namse_film_* khác.',
    parameters: {
      type: 'object',
      properties: { title: { type: 'string', description: 'Tên phim, ví dụ "Cô bé và chú robot"' } },
      required: ['title'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { slug: { type: 'string' }, dir: { type: 'string' }, title: { type: 'string' } }, required: ['slug', 'dir'] },
      render: (_a, r) => text(`Đã tạo dự án "${r.title}" (slug: ${r.slug})\nThư mục: ${r.dir}\nKịch bản: ${path.join(r.dir, 'script.md')} — người dùng có thể mở và sửa trực tiếp.`),
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      const p = initProject({ root: projectsRoot, title: args?.title, now })
      createProvenance(p.dir, { secrets, now }).append({ type: 'project-init', author: 'human', title: p.title })
      return { slug: p.slug, dir: p.dir, title: p.title }
    },
  }

  const projectList = {
    name: 'namse_film_project_list',
    description: 'Chỉ đọc. Liệt kê các dự án phim ngắn đã có.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { projects: { type: 'array', items: { type: 'object' } } }, required: ['projects'] },
      render: (_a, r) => text(r.projects.length ? r.projects.map((p) => `- ${p.slug}: ${p.title}`).join('\n') : 'Chưa có dự án nào.'),
    },
    async execute() {
      return { projects: listProjects(projectsRoot).map(({ slug, title, createdAt }) => ({ slug, title, createdAt })) }
    },
  }

  const scriptRead = {
    name: 'namse_film_script_read',
    description: 'Đọc script.md của dự án (luôn đọc lại trước khi sửa). Nếu người dùng đã tự sửa file kể từ lần đọc trước, tool ghi lại phần sửa (diff) vào provenance làm bằng chứng đóng góp sáng tạo của con người và báo lại. Trả về hash để truyền vào namse_film_script_write.',
    parameters: { type: 'object', properties: projectParam, required: ['project'], additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' }, hash: { type: 'string' }, humanEdit: {} }, required: ['text', 'hash'] },
      render: (_a, r) => text(`${r.humanEdit ? `Người dùng đã sửa kịch bản (+${r.humanEdit.added}/-${r.humanEdit.removed} dòng), đã ghi vào provenance. Giữ nguyên các chỗ họ sửa.\n\n` : ''}hash: ${r.hash}\n\n${r.text}`),
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      const { project, provenance } = open(args?.project)
      return readScript(project.dir, provenance)
    },
  }

  const scriptWrite = {
    name: 'namse_film_script_write',
    description: 'Ghi đè script.md bằng bản mới (bản nháp của AI hoặc nội dung người dùng đọc cho trong chat). Bắt buộc truyền baseHash lấy từ namse_film_script_read; nếu file đã bị người dùng sửa sau đó, tool từ chối để không làm mất phần họ sửa. Sau khi ghi, hãy mời người dùng duyệt và sửa trực tiếp.',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        text: { type: 'string', description: 'Toàn bộ nội dung script.md mới' },
        baseHash: { type: 'string', description: 'hash từ lần namse_film_script_read gần nhất' },
        author: { type: 'string', enum: ['ai', 'human'], description: '"human" nếu nội dung là chữ người dùng tự viết/đọc cho; mặc định "ai"' },
        note: { type: 'string', description: 'Ghi chú ngắn về thay đổi' },
      },
      required: ['project', 'text', 'baseHash'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { hash: { type: 'string' }, changed: { type: 'boolean' } }, required: ['hash', 'changed'] },
      render: (_a, r) => text(r.changed ? `Đã lưu script.md (hash mới: ${r.hash}).` : 'Không có gì thay đổi.'),
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      const { project, provenance } = open(args?.project)
      const r = writeScript(project.dir, provenance, { text: args?.text, baseHash: args?.baseHash, author: args?.author ?? 'ai', note: args?.note })
      return { hash: r.hash, changed: r.changed }
    },
  }

  const shotlist = {
    name: 'namse_film_shotlist',
    description: 'Chỉ đọc. Tách script.md thành danh sách cảnh (hình, nhân vật, lời thoại từng câu, âm thanh, kiểu ảnh/clip/nói-trước-camera) và báo lỗi định dạng nếu có.',
    parameters: { type: 'object', properties: projectParam, required: ['project'], additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { meta: { type: 'object' }, shots: { type: 'array', items: { type: 'object' } }, errors: { type: 'array', items: { type: 'string' } } }, required: ['shots', 'errors'] },
      render: (_a, r) => {
        const lines = r.shots.map((s) => `Cảnh ${s.index} [${KIND_LABEL[s.kind]}] ${s.image || '(chưa có hình)'}${s.lines.length ? `\n   ${s.lines.map((l) => `${l.speaker}: ${l.text}`).join('\n   ')}` : ''}`)
        if (r.errors.length) lines.push('', 'Lỗi:', ...r.errors.map((e) => `- ${e}`))
        return text(lines.join('\n'))
      },
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      const { project, provenance } = open(args?.project)
      return parseScript(readScript(project.dir, provenance).text)
    },
  }

  const providerParam = { type: 'string', enum: PROVIDERS, description: '"fal" (thật, tốn tiền, hỏi xác nhận trước) hoặc "mock" (chạy thử $0, không đăng được). Mặc định "fal".' }
  const generationSchema = {
    type: 'object',
    properties: { status: { type: 'string' }, asset: {}, costUsd: { type: 'number' }, spentUsd: { type: 'number' }, model: { type: 'string' } },
    required: ['status'],
  }
  const renderGeneration = (_a, r) => {
    if (r.status === 'cancelled') return text('Người dùng huỷ, không tạo gì và không tốn tiền.')
    const a = r.asset
    return text([
      r.status === 'cached' ? `Dùng lại kết quả cũ (không tốn tiền): ${a.id}` : `Đã tạo ${a.id} bằng ${r.model}${r.costUsd ? ` (~${formatUsd(r.costUsd)})` : ''}.`,
      `File: ${a.file}`,
      r.usedReference ? 'Có dùng ảnh tham chiếu nhân vật.' : '',
      `Dự án đã dùng ~${formatUsd(r.spentUsd ?? 0)}.`,
      'Tiếp theo: namse_film_review để người dùng duyệt.',
    ].filter(Boolean).join('\n'))
  }

  const generateImage = {
    name: 'namse_film_generate_image',
    description: 'Tạo ảnh 9:16 cho một cảnh (scene) trong script.md, hoặc ảnh tham chiếu cho một nhân vật (character). Prompt lấy từ dòng "Hình:" + mô tả cố định trong characters/<tên>.md; nếu nhân vật đã có ảnh tham chiếu thì dùng FLUX Kontext để giữ nhân vật nhất quán. Với provider fal, tool tự ước tính chi phí và HỎI NGƯỜI DÙNG trước khi tiêu tiền; kết quả giống hệt lần trước được dùng lại miễn phí.',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        scene: { type: 'integer', description: 'Số cảnh (N trong "## Cảnh N")' },
        character: { type: 'string', description: 'Tên nhân vật, để tạo ảnh tham chiếu (thay cho scene)' },
        provider: providerParam,
        prompt: { type: 'string', description: 'Prompt thay thế (khi người dùng chọn "Sửa prompt"); bỏ trống để dùng prompt từ kịch bản' },
        useReference: { type: 'boolean', description: 'Dùng ảnh tham chiếu nhân vật nếu có (mặc định true)' },
        regenerate: { type: 'boolean', description: 'Tạo lại với seed mới thay vì dùng kết quả cũ' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: { schema: generationSchema, render: renderGeneration },
    execute: (args, exec) => gen.generateImage(args, exec),
  }

  const generateClip = {
    name: 'namse_film_generate_clip',
    description: 'Tạo clip ngắn (image-to-video) từ ẢNH ĐÃ DUYỆT của một cảnh. Chỉ dùng cho 2–3 cảnh quan trọng mỗi video vì đắt. Với provider fal, tool ước tính chi phí và hỏi người dùng trước. Với mock, clip là ảnh tĩnh.',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        scene: { type: 'integer', description: 'Số cảnh' },
        provider: providerParam,
        prompt: { type: 'string', description: 'Mô tả chuyển động (tuỳ chọn)' },
        regenerate: { type: 'boolean' },
      },
      required: ['project', 'scene'],
      additionalProperties: false,
    },
    output: { schema: generationSchema, render: renderGeneration },
    execute: (args, exec) => gen.generateClip(args, exec),
  }

  const review = {
    name: 'namse_film_review',
    description: 'Kiểm tra kỹ thuật một tài sản (tỉ lệ 9:16, độ phân giải) rồi hỏi người dùng: Đồng ý / Tạo lại / Sửa prompt / Bỏ. Nếu người dùng đã trả lời trong chat, truyền decision. Ảnh tham chiếu nhân vật được duyệt sẽ thành characters/<tên>/ref.*. Quyết định được ghi vào provenance (đóng góp của con người).',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        assetId: { type: 'string', description: 'id tài sản từ namse_film_generate_* hoặc namse_film_assets' },
        decision: { type: 'string', enum: Object.keys(DECISIONS), description: 'Chỉ truyền khi người dùng đã nói rõ quyết định trong chat' },
        note: { type: 'string', description: 'Nhận xét của người dùng' },
      },
      required: ['project', 'assetId'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { status: { type: 'string' }, decision: { type: 'string' }, check: { type: 'object' }, next: { type: 'string' } }, required: ['status'] },
      render: (_a, r) => text(r.status === 'no-answer' ? 'Người dùng chưa chọn.' : [
        `${DECISIONS[r.decision]} → ${r.status}.`,
        r.check?.problems?.length ? `Cảnh báo kỹ thuật: ${r.check.problems.join('; ')}` : '',
        r.refFile ? `Đã lưu ảnh tham chiếu: ${r.refFile}` : '',
        r.decision === 'regenerate' ? 'Gọi lại tool tạo với regenerate: true.' : '',
        r.decision === 'edit' ? 'Hỏi người dùng prompt mới rồi gọi lại tool tạo với prompt đó.' : '',
      ].filter(Boolean).join('\n')),
    },
    async execute(args, exec) {
      const ctx = gen.load(args?.project)
      const asset = ctx.assets.get(args?.assetId)
      if (!asset) throw new Error(`Không tìm thấy tài sản ${args?.assetId}`)
      return reviewAsset({ assets: ctx.assets, provenance: ctx.provenance, projectDir: ctx.project.dir, asset, decision: args?.decision, note: args?.note, userQuestions, exec })
    },
  }

  const assets = {
    name: 'namse_film_assets',
    description: 'Chỉ đọc. Liệt kê tài sản của dự án (ảnh, clip, giọng...) với trạng thái duyệt, model, quyền thương mại, và tổng chi phí fal đã dùng.',
    parameters: { type: 'object', properties: projectParam, required: ['project'], additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { assets: { type: 'array', items: { type: 'object' } }, spentUsd: { type: 'number' } }, required: ['assets', 'spentUsd'] },
      render: (_a, r) => text([
        ...r.assets.map((a) => `- ${a.id} | ${a.character ? `nhân vật ${a.character}` : `Cảnh ${a.sceneIndex}`} | ${a.kind} | ${a.status} | ${a.mock ? 'mock' : a.model} | thương mại: ${a.commercialUse === true ? 'có' : a.commercialUse === false ? 'KHÔNG' : 'không rõ'}`),
        `Tổng chi phí fal (ước tính): ${formatUsd(r.spentUsd)}`,
      ].join('\n')),
    },
    async execute(args) {
      const ctx = gen.load(args?.project)
      return { assets: ctx.assets.list(), spentUsd: ctx.ledger.spent() }
    },
  }

  const assemble = {
    name: 'namse_film_assemble',
    description: 'Dựng video dọc 1080×1920 bằng ffmpeg từ các tài sản ĐÃ DUYỆT: ảnh (zoom chậm) hoặc clip mỗi cảnh, giọng đặt theo thời điểm từng câu, phụ đề lấy từ kịch bản, nhãn "Nội dung tạo bởi AI", SFX/nhạc tự hạ khi có giọng, âm lượng chuẩn −14 LUFS. Xuất out/video.mp4 (và out/video_nomusic.mp4 nếu có nhạc). draft: true cho phép dựng bản nháp khi còn thiếu ảnh/giọng (dùng ảnh trống, im lặng).',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        draft: { type: 'boolean', description: 'Dựng bản nháp dù còn thiếu tài sản' },
        showSpeaker: { type: 'boolean', description: 'Hiện tên người nói trước phụ đề' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { outputs: { type: 'array', items: { type: 'string' } }, totalSeconds: { type: 'number' }, missing: { type: 'array', items: { type: 'string' } } }, required: ['outputs'] },
      render: (_a, r) => text([
        `Đã dựng ${r.draft ? 'BẢN NHÁP ' : ''}${r.totalSeconds.toFixed(1)} giây: ${r.outputs.join(', ')}`,
        r.missing.length ? `Còn thiếu:\n- ${r.missing.join('\n- ')}` : '',
        r.mockUsed ? 'Có tài sản mock: video này chỉ để xem thử, không đăng được.' : '',
        r.hasMusic ? '' : 'Chưa có nhạc nền: khi đăng, chọn nhạc trong Commercial Music Library của TikTok.',
      ].filter(Boolean).join('\n')),
    },
    execute: (args, exec) => renderer.assemble(args, exec),
  }

  const complianceCheck = {
    name: 'namse_film_compliance_check',
    description: 'Kiểm tra trước khi đăng: video đã dựng bản chính, có nhãn AI, khớp kịch bản hiện tại; mọi tài sản đã dùng có nguồn rõ, được duyệt, không phải mock, được phép dùng thương mại; giọng là voice preset hoặc giọng tự thu đã xác nhận (không clone); nhạc rõ nguồn; không có từ bị cấm (người thật, thương hiệu, IP). Trả về danh sách CHẶN và CẢNH BÁO. Không phải tư vấn pháp lý.',
    parameters: { type: 'object', properties: projectParam, required: ['project'], additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, blockers: { type: 'array', items: { type: 'string' } }, warnings: { type: 'array', items: { type: 'string' } } }, required: ['ok', 'blockers', 'warnings'] },
      render: (_a, r) => text([
        r.ok ? '✅ Đạt kiểm tra tuân thủ. Có thể tạo gói đăng (namse_film_publish_pack).' : `⛔ CHƯA ĐẠT (${r.blockers.length} lỗi chặn):`,
        ...r.blockers.map((b) => `- ${b}`),
        r.warnings.length ? '\nCảnh báo (không chặn):' : '',
        ...r.warnings.map((w) => `- ${w}`),
      ].filter(Boolean).join('\n')),
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      return checkCompliance({ projectsRoot, project: args?.project, blockedTerms, secrets, now })
    },
  }

  const publish = {
    name: 'namse_film_publish_pack',
    description: 'Chỉ chạy được khi kiểm tra tuân thủ đạt. Tạo publish/caption.txt (caption + hashtag), publish/checklist.md (việc phải làm tay khi đăng: bật nhãn AI của TikTok, nhạc Commercial Music Library, công khai quảng cáo...), publish/credits.md (nguồn và license từng tài sản). Nên hỏi người dùng viết caption bằng lời của họ.',
    parameters: {
      type: 'object',
      properties: {
        ...projectParam,
        caption: { type: 'string', description: 'Caption do người dùng viết (khuyến khích); bỏ trống để dùng tiêu đề + câu mở đầu' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Hashtag thêm' },
        sponsored: { type: 'boolean', description: 'Video có quảng cáo, affiliate hoặc được trả tiền' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { video: { type: 'string' }, caption: { type: 'string' }, files: { type: 'array', items: { type: 'string' } } }, required: ['video', 'caption', 'files'] },
      render: (_a, r) => text([
        `Video để đăng: ${r.video}`,
        `Caption:\n${r.caption}`,
        `Đã tạo: ${r.files.join(', ')}`,
        'Làm theo publish/checklist.md khi đăng, nhớ bật nhãn "Nội dung do AI tạo" trên TikTok.',
        r.warnings.length ? `Cảnh báo:\n- ${r.warnings.join('\n- ')}` : '',
      ].filter(Boolean).join('\n\n')),
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted()
      return publishPack({ projectsRoot, project: args?.project, caption: args?.caption, tags: args?.tags ?? [], sponsored: Boolean(args?.sponsored), blockedTerms, secrets, now })
    },
  }

  return [projectInit, projectList, scriptRead, scriptWrite, shotlist, generateImage, generateClip, review, assets, assemble, complianceCheck, publish]
}
