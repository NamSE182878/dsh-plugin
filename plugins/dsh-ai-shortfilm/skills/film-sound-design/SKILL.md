---
name: film-sound-design
description: Thiết kế âm thanh 4 lớp cho phim ngắn (giọng TTS voiceId cố định, Kling LipSync, Mirelo SFX, nhạc từ TikTok Commercial Music Library), phụ đề lấy từ kịch bản, trộn ducking và chuẩn hoá −14 LUFS. Dùng khi làm giọng, khớp môi, tiếng động, nhạc hoặc dựng video.
---

# Âm thanh 4 lớp

| Lớp | Cách làm | Tool |
|---|---|---|
| 1. Giọng nói (thoại, lời dẫn) | TTS qua fal (MiniMax Speech hoặc ElevenLabs) với **`voiceId` cố định** của từng nhân vật; mỗi câu thoại 1 file. Hoặc giọng tự thu thả vào `audio/voice/` | `namse_film_generate_voice` |
| 2. Khớp môi | Chỉ cảnh `nói-trước-camera`: **Kling LipSync (audio-to-video)** dùng **chính file TTS** của lớp 1 | `namse_film_lipsync` |
| 3. Tiếng động & không khí | Clip: giữ native audio ở mức nhỏ làm nền. Cảnh ảnh tĩnh: **Mirelo SFX** (video-to-audio). Có thể tắt | `namse_film_generate_sfx` |
| 4. Nhạc nền | **Mặc định không ghép nhạc vào file.** Khi đăng, chọn nhạc trên TikTok từ **Commercial Music Library** | (lúc đăng) |

## Lớp 1: giọng nói

- Lấy `voiceId` từ `characters/<tên>.md`. **Không bao giờ đổi giọng giữa các cảnh hay các tập.**
- **Không clone giọng**, không nhái giọng người thật hay người nổi tiếng. Chỉ dùng voice preset, hoặc giọng tự thu (`source: self-recorded`) khi người dùng xác nhận đó là giọng của chính họ. `namse_film_compliance_check` chặn giọng ngoài danh sách preset trừ trường hợp tự thu.
- Tiếng Việt ⚠️: cho người dùng nghe thử trước khi làm cả video; nếu đọc sai dấu, sửa chính tả/ngắt câu trong kịch bản hoặc chuyển sang tự thu.
- Độ dài từng file giọng **quyết định thời lượng từng cảnh**, nên làm giọng trước khi chốt clip.

## Lớp 2: khớp môi

- Chỉ cho cảnh `Kiểu: nói-trước-camera`. Kling LipSync cần **video đầu vào** ⚠️ → chi phí = `generate_clip` + `lipsync`; nói rõ cả 2 khoản khi hỏi xác nhận.
- **Không dùng âm thanh native của Seedance/Kling cho lời thoại**: mỗi clip có thể ra một giọng khác, tiếng Việt chưa kiểm chứng. Native audio chỉ làm tiếng nền.

## Lớp 3: tiếng động

- Gợi ý lấy từ dòng `Âm thanh:` trong kịch bản.
- Dùng **Mirelo SFX** (gắn nhãn commercial, khoảng $0.01/giây ⚠️). **Không dùng MMAudio** (trọng số gốc CC-BY-NC, không rõ quyền thương mại).

## Lớp 4: nhạc

- Mặc định: không có nhạc trong file. Nhắc người dùng thêm nhạc trên TikTok từ **Commercial Music Library** khi đăng; đây là cách an toàn nhất để còn kiếm tiền.
- Tuỳ chọn: nhạc tạo bằng model có license thương mại (ví dụ Sonilo trên fal), ghi model và nguồn vào provenance.
- **Không bao giờ dùng file nhạc tải trên mạng**, nhạc trong thư viện cá nhân, hay nhạc "không bản quyền" không rõ nguồn.

## Phụ đề

- Lấy **thẳng từ lời thoại trong `script.md`** (biết chính xác chữ); thời điểm lấy từ độ dài từng file giọng. Không cần Whisper.
- Burn vào video: chữ lớn, viền/đổ bóng dễ đọc, nằm trong **vùng an toàn** của TikTok (tránh mép dưới có caption và cột nút bên phải).

## Trộn và dựng (`namse_film_assemble`)

- Giọng là chính. Nhạc và SFX **tự hạ khi có giọng** (sidechain ducking).
- Chuẩn hoá âm lượng khoảng **−14 LUFS** (loudnorm).
- Video có dòng nhãn "Nội dung tạo bởi AI".
- Xuất 2 file: `out/video.mp4` (đủ âm thanh) và `out/video_novoice_music.mp4` để người dùng tự thêm nhạc TikTok.
- Sau khi dựng, nhắc người dùng xem lại: giọng rõ, môi khớp lời, phụ đề khớp thời điểm, SFX không lấn giọng.

## Chi phí

Trước mỗi lô gọi fal (TTS, lip-sync, SFX): nêu số câu/số giây, ước tính tổng và hỏi xác nhận. TTS khoảng $0.05–0.10 / 1.000 ký tự ⚠️. Dùng provider `mock` (giọng là khoảng lặng đúng độ dài) khi chạy thử.
