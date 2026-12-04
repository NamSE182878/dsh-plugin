---
name: film-character-bible
description: Tạo nhân vật AI GỐC và hồ sơ nhân vật characters/<tên>.md (ngoại hình cố định, trang phục, tính cách, ảnh tham chiếu, voiceId cố định). Dùng khi người dùng muốn tạo hoặc sửa nhân vật cho phim ngắn.
---

# Hồ sơ nhân vật (character bible)

Nhân vật phải là **sáng tạo gốc của người dùng**. Hồ sơ này vừa giúp nhân vật nhất quán qua mọi cảnh và mọi video, vừa là bằng chứng đóng góp sáng tạo của con người.

## Tuyệt đối không

- Giống **người thật** hoặc **người nổi tiếng** (diễn viên, ca sĩ, KOL, chính trị gia…), kể cả "hơi giống", "phong cách của", "trông như".
- Lấy nhân vật, thế giới, trang phục đặc trưng của **phim, anime, manga, game, truyện** có sẵn.
- Logo, **thương hiệu**, linh vật, đồng phục của tổ chức có thật.
- **Clone hay nhái giọng** người thật. Chỉ dùng voice preset của dịch vụ TTS, hoặc giọng tự thu của chính người dùng.
- Đưa tên người thật hay tên IP vào prompt, kể cả như "tham khảo".

Nếu người dùng đề nghị một trong các điều trên: giải thích ngắn lý do (luật VN, chính sách TikTok, nguy cơ mất kiếm tiền) và giúp họ biến tấu thành ý tưởng gốc thật sự (đổi nhiều đặc điểm, không chỉ đổi tên).

## Quy trình

1. Hỏi người dùng các ý chính: vai trò trong câu chuyện, tuổi ước lượng, tính cách, phong cách hình ảnh (3D, hoạt hình 2D, bán thực…). Đề xuất 2–3 phương án, để **người dùng chọn và chỉnh**.
2. Viết **mô tả ngoại hình cố định** (một đoạn tiếng Anh ngắn, 30–60 từ, dùng nguyên văn trong mọi prompt): khuôn mặt, kiểu và màu tóc, màu mắt, dáng người, dấu hiệu nhận dạng riêng.
3. Viết **trang phục mặc định** (và tối đa 1–2 bộ phụ nếu cần), cũng bằng mô tả cố định.
4. Tạo ảnh tham chiếu bằng `namse_film_generate_image` (FLUX, khung 9:16, toàn thân hoặc nửa người, nền trơn). **Ước tính chi phí và hỏi trước khi gọi fal**; dùng provider `mock` nếu đang chạy thử. Cho người dùng duyệt bằng `namse_film_review`; lưu ảnh được chọn làm ảnh tham chiếu.
5. Chọn **`voiceId` cố định**: đề xuất vài voice preset phù hợp (TTS qua fal: MiniMax Speech hoặc ElevenLabs), tạo 1–2 câu nghe thử bằng `namse_film_generate_voice` (hỏi chi phí trước), để người dùng chọn. Nếu người dùng tự thu giọng: ghi `source: self-recorded` và xác nhận đó là **giọng của chính họ**.
6. Ghi hồ sơ vào `characters/<tên>.md`. Từ đó về sau **không đổi** mô tả cố định, ảnh tham chiếu hay `voiceId` trừ khi người dùng chủ động yêu cầu.

## Mẫu `characters/<tên>.md`

```markdown
# <Tên nhân vật>

- Vai trò: ...
- Tuổi ước lượng: ...
- Tính cách: 3–5 tính từ + một thói quen hay câu cửa miệng riêng
- Phong cách hình ảnh: ...

## Ngoại hình cố định (dùng nguyên văn trong prompt)
<đoạn tiếng Anh 30–60 từ>

## Trang phục
- Mặc định: <mô tả cố định>
- Phụ (tuỳ chọn): ...

## Ảnh tham chiếu
- characters/<tên>/ref.png  (model: ..., ngày duyệt: ...)

## Giọng
- voiceId: <id preset>   # hoặc file tự thu
- source: preset | self-recorded
- Ghi chú: tốc độ, cảm xúc mặc định

## Ghi chú sáng tạo của tác giả
<những quyết định do người dùng đưa ra: vì sao chọn ngoại hình, tính cách này>
```

Mục "Ghi chú sáng tạo của tác giả" nên do người dùng tự viết hoặc tự sửa; nó củng cố bằng chứng quyền tác giả.
