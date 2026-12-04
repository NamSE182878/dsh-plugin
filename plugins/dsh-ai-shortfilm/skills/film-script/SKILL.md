---
name: film-script
description: Viết và duyệt kịch bản phim ngắn TikTok 30–90 giây theo đúng định dạng script.md (front-matter + các khối ## Cảnh N). Dùng khi người dùng cần kịch bản mới, sửa kịch bản, hoặc chia một câu chuyện thành nhiều video.
---

# Kịch bản phim ngắn

## Nguyên tắc nội dung

- **Độ dài 30–90 giây**, khoảng 5–12 cảnh. Tiếng Việt nói tự nhiên khoảng 2,5–3 từ/giây; tính tổng số chữ thoại để ước thời lượng.
- **2 giây đầu phải giữ chân người xem**: câu mở là một câu hỏi, một tình huống lạ, một xung đột, hoặc một hình ảnh bất ngờ. Không mở bằng chào hỏi hay giới thiệu dài.
- Một ý chính mỗi video; kết bằng cú twist, câu chốt, hoặc móc sang tập sau.
- Chỉ dùng nhân vật có hồ sơ trong `characters/` (xem `film-character-bible`). Không nhắc tên người thật, thương hiệu, IP phim/anime/game.
- **Không tái hiện sự kiện có thật** hay đóng giả người thật; tránh nội dung dễ bị hiểu nhầm là tin thật.
- Tối đa **2–3 cảnh `clip`** mỗi video (tốn tiền); còn lại là `ảnh`. Cảnh `nói-trước-camera` dùng khi nhân vật nói thẳng vào ống kính và cần khớp môi (tốn cả clip + lipsync).

## Định dạng `script.md` (bắt buộc đúng)

```markdown
---
title: <tên video>
series: <tên series, tuỳ chọn>
episode: 1
targetSeconds: 60
characters: [<tên-1>, <tên-2>]
---

## Cảnh 1
Hình: <mô tả hình ảnh: bối cảnh, góc máy, hành động>
Nhân vật: <tên-1>
Lời thoại:
<tên-1>: <câu thoại>
Âm thanh: <SFX gợi ý, ví dụ: tiếng mưa nhẹ>
Kiểu: nói-trước-camera

## Cảnh 2
Hình: ...
Nhân vật: <tên-1>, <tên-2>
Lời thoại:
<tên-1>: <câu>
<tên-2>: <câu>
Âm thanh: ...
Kiểu: ảnh
```

Quy tắc định dạng:
- Tiêu đề cảnh đúng dạng `## Cảnh N`, N tăng dần từ 1.
- Mỗi cảnh có đủ các dòng `Hình:`, `Nhân vật:`, `Lời thoại:`, `Âm thanh:`, `Kiểu:`.
- `Lời thoại:` có thể theo sau bởi nhiều dòng `Tên: câu`. Lời dẫn dùng tên `Dẫn`. Cảnh không thoại để trống sau `Lời thoại:`.
- `Kiểu:` chỉ nhận `ảnh`, `clip` hoặc `nói-trước-camera`.
- Câu thoại chính là phụ đề, nên viết đúng chính tả, câu ngắn (≤ 12 từ mỗi câu là đẹp).

## Quy trình

1. Hỏi ý tưởng, độ dài, nhân vật nào xuất hiện. Nếu người dùng tự viết kịch bản, chỉ giúp chuyển sang đúng định dạng, **giữ nguyên câu chữ của họ**.
2. Viết bản nháp và lưu bằng `namse_film_script_write` (bản nháp này được ghi là do AI viết).
3. **Luôn yêu cầu người dùng duyệt.** Tóm tắt ngắn: số cảnh, thời lượng ước tính, các cảnh `clip`/`nói-trước-camera`. Rồi mời họ:
   - sửa trực tiếp file `script.md` trong thư mục dự án, hoặc
   - nói thay đổi trong chat (bạn sửa và ghi lại).
4. **Khuyến khích người dùng tự tay sửa**: câu mở, lời thoại, cú twist. Giải thích ngắn: theo **Luật SHTT sửa đổi 2025**, sản phẩm hoàn toàn do AI tạo ra không được bảo hộ quyền tác giả; những chỉnh sửa sáng tạo của họ (được ghi diff vào `provenance.jsonl`) là bằng chứng đóng góp của con người.
5. Sau khi họ sửa, gọi `namse_film_script_read` để đọc bản mới (tool phát hiện sửa tay và ghi diff). Kiểm tra lại định dạng; báo lỗi định dạng cụ thể nếu có, không tự viết lại nội dung họ đã sửa.
6. Chỉ chuyển sang `namse_film_shotlist` khi người dùng **nói rõ đã duyệt**.

## Series nhiều tập

Chia câu chuyện thành các tập độc lập xem được, mỗi tập 1 file `script.md` trong dự án riêng hoặc thư mục con; giữ nguyên nhân vật, `voiceId`, phong cách hình ảnh qua các tập.
