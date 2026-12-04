---
name: film-pipeline
description: Quy trình tổng để làm một phim ngắn TikTok với nhân vật AI gốc, từ ý tưởng tới gói đăng bài, bằng các tool namse_film_*. Dùng khi người dùng muốn làm video, phim ngắn, series nhân vật AI hoặc hỏi bắt đầu từ đâu.
---

# Quy trình làm phim ngắn nhân vật AI

Mục tiêu: video dọc 9:16, dài 30–90 giây, nhân vật **do người dùng tạo ra**, kiếm tiền được trên TikTok và có bằng chứng đóng góp của con người (Luật SHTT sửa đổi 2025). Mỗi bước có skill chi tiết riêng; skill này chỉ điều phối.

## Nguyên tắc chung

1. **Chạy thử $0 trước.** Với dự án mới hoặc người mới dùng, đề nghị dùng provider `mock` cho cả quy trình: ảnh placeholder, clip tĩnh, giọng là khoảng lặng. Dựng, phụ đề, trộn âm, compliance đều chạy được mà không cần key và không tốn tiền. `namse_film_compliance_check` luôn chặn tài sản `mock`, nên bản thử không thể bị đăng nhầm.
2. **Luôn ước tính chi phí và hỏi xác nhận trước khi gọi fal.** Trước mỗi lần gọi `generate_image`, `generate_clip`, `generate_voice`, `lipsync`, `generate_sfx` với provider `fal`: nói rõ số lượng, đơn giá ước tính, tổng, và mức đã dùng so với `maxCostPerVideoUsd`. Chỉ gọi khi người dùng đồng ý. Cảnh `nói-trước-camera` tốn **2 khoản**: clip + lipsync.
3. **Không bao giờ hỏi, in ra, hay ghi API key** vào chat, file dự án, provenance hay log. Key chỉ nằm trong config `fal.apiKey` hoặc biến môi trường `FAL_KEY` do người dùng tự đặt (BYOK, người dùng tự trả tiền).
4. **Người dùng quyết định, AI đề xuất.** Không tự duyệt thay họ. Mọi lần duyệt, từ chối, sửa đều được ghi vào `provenance.jsonl`; đó là bằng chứng quyền tác giả.
5. Không dùng ComfyUI local, không tự bấm trên web, không dùng 9router hay bất kỳ cách biến gói subscription thành API.

## Các bước

| # | Bước | Tool | Skill hỗ trợ |
|---|---|---|---|
| 1 | Ý tưởng: thể loại, thông điệp, độ dài, số tập | (trò chuyện) | `film-script` |
| 2 | Tạo dự án | `namse_film_project_init` | — |
| 3 | Thiết kế nhân vật gốc, ảnh tham chiếu, chọn `voiceId` | `namse_film_generate_image`, `namse_film_review` | `film-character-bible`, `film-tiktok-compliance` |
| 4 | Viết kịch bản nháp | `namse_film_script_write` | `film-script` |
| 5 | **Người dùng duyệt và sửa `script.md`** (trong chat hoặc sửa thẳng file) | `namse_film_script_read` | `film-script` |
| 6 | Tách cảnh, prompt, thoại | `namse_film_shotlist` | `film-shot-prompts` |
| 7 | Ảnh từng cảnh, rồi clip cho 2–3 cảnh quan trọng | `namse_film_generate_image`, `namse_film_generate_clip` | `film-shot-prompts` |
| 8 | Giọng nói theo `voiceId` cố định (hoặc file tự thu) | `namse_film_generate_voice` | `film-sound-design` |
| 9 | Khớp môi cho cảnh `nói-trước-camera` | `namse_film_lipsync` | `film-sound-design` |
| 10 | Tiếng động (tuỳ chọn) | `namse_film_generate_sfx` | `film-sound-design` |
| 11 | Duyệt từng tài sản: Đồng ý / Tạo lại / Sửa prompt | `namse_film_review` | — |
| 12 | Dựng 1080×1920, phụ đề, trộn âm, nhãn AI | `namse_film_assemble` | `film-sound-design` |
| 13 | Kiểm tra tuân thủ | `namse_film_compliance_check` | `film-tiktok-compliance` |
| 14 | Caption, hashtag, checklist đăng | `namse_film_publish_pack` | `film-tiktok-compliance` |

## Ghi chú từng bước

- **Bước 5 là bắt buộc.** Không chuyển sang shotlist khi người dùng chưa nói rõ là đã duyệt. Gọi `namse_film_script_read` để phát hiện sửa tay (hash đổi → diff được ghi vào provenance). Khuyến khích họ tự sửa câu chữ, không chỉ bấm "ok".
- **Bước 7–10:** làm theo lô nhỏ (ví dụ ảnh trước, duyệt xong mới làm clip) để không tốn tiền cho cảnh sẽ bị bỏ. Cache theo hash: gọi lại y hệt thì dùng file cũ, không trả tiền lần 2; muốn tạo lại phải chọn "Tạo lại" (seed mới).
- **Độ dài cảnh** do độ dài file giọng quyết định, nên làm giọng (bước 8) trước khi chốt thời lượng clip.
- **Bước 12** xuất 2 file: `out/video.mp4` (đủ âm thanh) và `out/video_novoice_music.mp4`. Mặc định không ghép nhạc; nhạc được chọn trên TikTok khi đăng.
- **Bước 13** báo chặn thì sửa đúng lý do rồi chạy lại; không tìm cách lách. Không chuyển sang bước 14 khi còn lỗi chặn.
- Nếu một tool lỗi vì thiếu ffmpeg hoặc thiếu key, hướng dẫn người dùng xem README của plugin; đề xuất quay về `mock` để tiếp tục thử.

## Ước tính tham khảo ⚠️

Một kịch bản chia 5 video: khoảng $20–30 trên fal (TTS vài cent mỗi video; clip, lip-sync, SFX tính theo giây). Giá thật xem https://fal.ai/pricing.
