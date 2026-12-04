# dsh-ai-shortfilm

Làm phim ngắn dọc (TikTok) về **nhân vật AI do bạn tự sáng tạo**, ngay trong DeepSeek Harness (DSH):
kịch bản → nhân vật → ảnh/clip từng cảnh → dựng 1080×1920 có phụ đề và nhãn AI → kiểm tra tuân thủ → gói đăng bài.

Ảnh và clip được tạo qua **API chính thức của fal.ai bằng key của chính bạn** (BYOK: bạn tự trả tiền, plugin không chứa key của ai).
Máy không cần GPU. Có chế độ **chạy thử miễn phí** (`mock`) để thử toàn bộ quy trình trước khi nạp tiền.

> **Trạng thái 0.1.0.** Đã có: dự án, kịch bản, tách cảnh, tạo ảnh/clip, duyệt, dựng video, kiểm tra tuân thủ, gói đăng, giao diện Storyboard.
> **Chưa có:** tạo giọng đọc (TTS), khớp môi, tiếng động. Trong lúc chờ, video dựng được với giọng bạn tự thu (xem bên dưới) hoặc ở dạng bản nháp im lặng.
> Plugin chưa được chạy thử bên trong một bản DSH thật; các phần lõi đã có test tự động.

## Cài đặt
1. **ffmpeg** (dựng video):
   ```powershell
   winget install Gyan.FFmpeg
   ```
   Cài xong, khởi động lại DSH để DSH thấy ffmpeg.
2. **Key fal.ai** (chỉ cần khi tạo ảnh/clip thật): lấy ở https://fal.ai/dashboard/keys, rồi đặt biến môi trường người dùng `FAL_KEY` (hoặc `fal.apiKey` trong cấu hình plugin, xem bên dưới).
   ```powershell
   [Environment]::SetEnvironmentVariable('FAL_KEY', '<key của bạn>', 'User')
   ```
   **Nên đặt giới hạn chi tiêu (spend limit) trên trang fal**, để nếu lộ key thì thiệt hại có giới hạn.
3. Cài plugin: DSH → **Plugins** → cài từ Git, dán link repo của plugin, rồi khởi động lại DSH.
   Khi phát triển, cài từ thư mục: `link:D:\Documents\deepseek-harness\dsh-plugin\plugins\dsh-ai-shortfilm`.

## Bắt đầu
Nói với agent trong DSH, ví dụ: *"Làm một phim ngắn 45 giây về cô bé Mai và chú robot, chạy thử bằng mock trước."*
Skill `film-pipeline` hướng dẫn agent đi đúng thứ tự. Các bước chính:

1. `namse_film_project_init` tạo thư mục dự án trong `~/ShortFilms/<tên>/`.
2. Agent viết kịch bản nháp vào `script.md`. **Bạn mở file đó và sửa trực tiếp** (VS Code, Notepad…), hoặc sửa trong chat.
3. Tạo nhân vật và ảnh tham chiếu, rồi ảnh từng cảnh (`provider: "mock"` để thử miễn phí).
4. Duyệt từng ảnh: Đồng ý / Tạo lại / Sửa prompt / Bỏ.
5. Dựng video, kiểm tra tuân thủ, tạo gói đăng. Đăng tay lên TikTok theo `publish/checklist.md`.

## Giao diện Storyboard
Trong DSH, mở menu ⋯ của một đoạn chat bất kỳ → **Mở Storyboard phim ngắn**. Trang mở toàn màn hình (Esc để đóng) và dùng chung file với agent:
- sửa và lưu `script.md` (được ghi là chữ của bạn trong provenance);
- lưới cảnh: xem ảnh/clip, lịch sử các bản, nghe giọng từng câu, các nút Tạo ảnh / Tạo clip / Đồng ý / Tạo lại / Sửa prompt / Bỏ;
- chọn **Chạy thử $0** (mock) hoặc **fal (tốn tiền)**: với fal, trang hiện ước tính chi phí và chỉ gửi yêu cầu khi bạn bấm Tạo;
- dựng bản nháp / bản chính, xem video, chạy kiểm tra tuân thủ và xem danh sách chặn/cảnh báo.

## Định dạng `script.md`
```markdown
---
title: Mai và chú robot
tags: [robot, tinhban]
---
## Cảnh 1
Hình: Cô bé tóc ngắn đứng dưới mưa, ánh đèn neon
Nhân vật: Mai
Lời thoại:
  Mai: Cậu có nghe thấy tiếng mưa không?
  Bo: Có chứ.
Âm thanh: tiếng mưa rơi
Kiểu: ảnh            # ảnh | clip | nói-trước-camera
```
Gõ không dấu (`Canh`, `Hinh`, `Kieu`) cũng được.

## Tool cho agent
| Tool | Việc |
|---|---|
| `namse_film_project_init` / `namse_film_project_list` | Tạo / liệt kê dự án |
| `namse_film_script_read` / `namse_film_script_write` | Đọc kịch bản (phát hiện bạn sửa tay và ghi lại) / ghi bản mới. Ghi bị từ chối nếu file đã bị bạn sửa sau lần đọc trước, để không mất chữ của bạn |
| `namse_film_shotlist` | Tách kịch bản thành cảnh, báo lỗi định dạng |
| `namse_film_generate_image` | Ảnh 9:16 cho một cảnh, hoặc ảnh tham chiếu cho một nhân vật. Nhân vật có ảnh tham chiếu thì dùng FLUX Kontext để giữ nhất quán |
| `namse_film_generate_clip` | Clip từ ảnh đã duyệt (chỉ nên dùng cho 2–3 cảnh vì đắt) |
| `namse_film_review` | Kiểm tra tỉ lệ/độ phân giải, rồi hỏi bạn duyệt |
| `namse_film_assets` | Liệt kê tài sản, trạng thái duyệt, quyền thương mại, tổng chi phí |
| `namse_film_assemble` | Dựng `out/video.mp4` (và `out/video_nomusic.mp4` nếu có nhạc) |
| `namse_film_compliance_check` | Kiểm tra trước khi đăng: danh sách chặn và cảnh báo |
| `namse_film_publish_pack` | Chỉ chạy khi kiểm tra đạt: caption, hashtag, checklist đăng, credits |

Kèm 6 skill: `film-pipeline`, `film-character-bible`, `film-script`, `film-shot-prompts`, `film-sound-design`, `film-tiktok-compliance`.

## Chi phí và an toàn khi tiêu tiền
- Trước **mỗi** lần gọi fal, plugin hiện ước tính chi phí và **hỏi bạn**. Chọn Huỷ thì không có yêu cầu nào được gửi.
- Giới hạn mỗi dự án: `maxCostPerVideoUsd` (mặc định $5). Vượt giới hạn thì chặn trước khi hỏi.
- Gọi lại y hệt lần trước thì dùng file cũ, không trả tiền lần hai. "Tạo lại" thì đổi seed và tính tiền.
- Số tiền plugin hiện là **ước tính** theo bảng giá tham khảo, không phải số fal thực trừ. Đối chiếu trên trang billing của fal.
- Giá tham khảo: ảnh FLUX schnell ~$0.003/megapixel (≈$0.01/ảnh 1080×1920), FLUX Kontext ~$0.04/ảnh.
- Model clip video **chưa có mặc định**: bạn tự chọn sau khi thử, rồi khai báo model và giá trong cấu hình. Model chưa rõ giá thì plugin từ chối chạy.

## Cấu hình
Tất cả đều tuỳ chọn:
```json
{
  "projectsRoot": "D:\\ShortFilms",
  "ffmpegPath": "C:\\...\\ffmpeg.exe",
  "maxCostPerVideoUsd": 5,
  "blockedTerms": ["tên người nổi tiếng", "tên thương hiệu", "tên nhân vật phim"],
  "fal": {
    "apiKey": "(nên dùng biến môi trường FAL_KEY thay vì ghi ở đây)",
    "models": { "image": "fal-ai/flux/schnell", "imageRef": "fal-ai/flux-pro/kontext", "video": "<endpoint image-to-video bạn chọn>" },
    "prices": { "<endpoint video>": { "unit": "second", "usd": 0.2 } },
    "licenses": { "<endpoint video>": { "license": "…", "commercialUse": true } },
    "videoSeconds": 5,
    "videoParams": { "duration": "5" }
  }
}
```
`unit` là `image`, `megapixel` hoặc `second`. Chỉ đặt `commercialUse: true` khi bạn đã tự đọc trang model trên fal.

## Giọng tự thu (trong lúc chưa có TTS)
Thêm file giọng vào dự án như một tài sản `voice` (mỗi câu thoại một file, `lineIndex` đếm từ 0 trong cảnh) với `source: "self-recorded"`.
Bước kiểm tra tuân thủ yêu cầu bạn xác nhận đó là **giọng của chính bạn** (`confirmedOwnVoice: true`). Giọng clone hoặc nhái người thật luôn bị chặn.

## Pháp lý: plugin làm gì và không làm gì
Plugin được thiết kế theo các quy định đã tìm hiểu (Luật SHTT sửa đổi 2025, Luật Trí tuệ nhân tạo 2025 và Nghị định 142/2026 về gắn nhãn, Nghị định 147/2024, chính sách nhãn AI và tính nguyên bản của TikTok):
- **Nhãn "Nội dung tạo bởi AI"** luôn có trên video, không có tuỳ chọn tắt. Checklist nhắc bật nhãn AI của TikTok khi đăng.
- **Bằng chứng đóng góp của con người:** `provenance.jsonl` ghi mọi lần bạn sửa kịch bản (kèm diff), mọi quyết định duyệt, mọi tài sản được tạo bằng model nào. Hãy giữ file này.
- **Chặn đăng** khi: còn tài sản mock, model không cho/không rõ quyền thương mại, giọng clone, nhạc không rõ nguồn, video không khớp kịch bản hiện tại, có từ trong `blockedTerms`.
- **Không làm được:** plugin không nhìn ảnh để biết có giống người thật hay nhân vật có sẵn không. Việc đó là của bạn khi duyệt.

**Trách nhiệm người dùng.** Người đăng video chịu trách nhiệm tuân thủ pháp luật, chính sách TikTok và điều khoản của công cụ AI. Plugin chỉ hỗ trợ kiểm tra; đây **không phải tư vấn pháp lý**. Quy định và điều khoản thay đổi thường xuyên, hãy tự kiểm tra bản mới nhất. Plugin không gửi bất kỳ dữ liệu nào về cho tác giả.

**Kiếm tiền ở Việt Nam:** theo trang Creator Academy của TikTok, Creator Rewards (trả tiền theo lượt xem) chưa mở cho Việt Nam. Nguồn thu thực tế thường là quà LIVE, TikTok Shop Affiliate, hợp tác thương hiệu. Có affiliate hoặc được trả tiền thì phải bật công khai nội dung quảng cáo.

## Thư mục dự án
```
~/ShortFilms/<tên>/
├── project.json        script.md          provenance.jsonl    assets.json
├── characters/<tên>.md, characters/<tên>/ref.png
├── shots/scene-NN/     audio/voice|sfx|music/
├── out/video.mp4, out/subs.ass, out/manifest.json, out/compliance.json
└── publish/caption.txt, checklist.md, credits.md
```

## Cách hoạt động
| File | Vai trò |
|---|---|
| `index.js` | Đọc cấu hình, đăng ký tool, mọi skill trong `skills/`, và các route của Storyboard |
| `client.js`, `ui/storyboard.html`, `src/route.js` | Mục menu mở overlay chứa trang Storyboard; trang HTML thuần (không tải gì từ Internet); các route JSON + phục vụ file media (có Range) |
| `src/project.js`, `src/script.js`, `src/shotlist.js`, `src/provenance.js` | Dự án, kịch bản (phát hiện sửa tay, diff), tách cảnh, nhật ký nguồn gốc |
| `src/providers/fal.js` | Queue API của fal: gửi, chờ, lấy kết quả, huỷ. Key chỉ gửi tới `queue.fal.run` |
| `src/providers/mock.js` | Ảnh PNG và giọng im lặng giả, $0 |
| `src/generate.js`, `src/cost.js`, `src/assets.js`, `src/review.js` | Tạo ảnh/clip, ước tính và giới hạn chi phí, sổ tài sản + cache, duyệt |
| `src/timeline.js`, `src/subtitles.js`, `src/assemble.js`, `src/render.js`, `src/ffmpeg.js` | Dòng thời gian theo giọng, phụ đề ASS, lệnh ffmpeg, dựng video |
| `src/compliance.js`, `src/publish.js` | Kiểm tra tuân thủ, gói đăng |

## Kiểm thử
```powershell
npm test
```
53 test, chạy trên thư mục tạm và một server fal giả (không tốn credit). Test dựng video thật tự bỏ qua nếu máy chưa có ffmpeg.

Mã nguồn được phát triển trong [NamSE182878/dsh-plugin](https://github.com/NamSE182878/dsh-plugin), và được tự động tách sang repo riêng mỗi lần phát hành.
