---
name: film-shot-prompts
description: Viết prompt ảnh và clip cho từng cảnh sao cho nhân vật nhất quán (mô tả cố định + ảnh tham chiếu FLUX Kontext), khung dọc 9:16, chỉ 2–3 cảnh clip mỗi video. Dùng khi tách shotlist, tạo ảnh hoặc clip, hoặc khi nhân vật bị lệch mặt/trang phục.
---

# Prompt cảnh quay nhất quán

## Nhân vật nhất quán

1. **Lặp nguyên văn mô tả cố định** (ngoại hình + trang phục) từ `characters/<tên>.md` trong mọi prompt có nhân vật đó. Không diễn đạt lại, không rút gọn, không thêm tính từ mâu thuẫn.
2. **Luôn đưa ảnh tham chiếu** của nhân vật khi tạo ảnh cảnh: `namse_film_generate_image` dùng FLUX Kontext (model `imageRef`) với ảnh tham chiếu. Chỉ dùng FLUX thường (không tham chiếu) cho cảnh không có nhân vật hoặc khi tạo ảnh tham chiếu lần đầu.
3. Cảnh có 2 nhân vật: mô tả rõ ai ở đâu (trái/phải, trước/sau); tốt nhất mỗi cảnh chỉ 1 nhân vật nói, nhân vật kia ở hậu cảnh.
4. Nếu nhân vật bị lệch (mặt, tóc, màu áo): chọn "Sửa prompt" hoặc "Tạo lại" trong `namse_film_review`; không sửa mô tả cố định trong hồ sơ để "chiều" một ảnh lỗi.

## Cấu trúc prompt ảnh (tiếng Anh)

```
vertical 9:16 frame, <góc máy: close-up / medium shot / wide shot>, <mô tả cố định nhân vật>, <trang phục cố định>, <hành động/biểu cảm>, <bối cảnh>, <ánh sáng>, <phong cách hình ảnh của series>, subject centered, clear space at top and bottom for captions
```

- **Luôn khung dọc 9:16** (xuất 1080×1920). Chủ thể nằm giữa; chừa khoảng trống phía trên và dưới cho phụ đề và giao diện TikTok (vùng an toàn).
- Giữ cùng một câu "phong cách hình ảnh" cho cả series.
- Không có tên người thật, tên nghệ sĩ, tên phim/anime/game, logo, thương hiệu trong prompt. Không có chữ trong ảnh (phụ đề được thêm khi dựng).
- Cảnh `nói-trước-camera`: nhân vật nhìn thẳng ống kính, mặt rõ, miệng không bị che, ánh sáng đều trên mặt (để lip-sync đẹp).

## Clip (image-to-video)

- **Chỉ 2–3 cảnh `clip` mỗi video** (cộng cả cảnh `nói-trước-camera`, vì lip-sync cần video đầu vào). Chọn cảnh có hành động quan trọng nhất. Cảnh `ảnh` còn lại được cho chuyển động nhẹ bằng ffmpeg khi dựng.
- `namse_film_generate_clip` lấy **ảnh cảnh đã duyệt** làm khung đầu (Seedance hoặc Kling image-to-video).
- Prompt clip chỉ mô tả **chuyển động**: chuyển động máy (slow push-in, gentle pan) + hành động đơn giản, 1 hành động mỗi clip. Không mô tả lại ngoại hình (ảnh đầu vào đã giữ).
- Thời lượng clip lấy theo độ dài giọng của cảnh đó (xem `film-sound-design`), làm tròn lên mức model hỗ trợ.
- Không dùng âm thanh native của clip cho lời thoại.

## Chi phí

Trước mỗi lô `generate_image` / `generate_clip` với provider `fal`: liệt kê số ảnh, số clip × số giây, ước tính tổng, và hỏi xác nhận. Làm ảnh và duyệt xong rồi mới làm clip. Dùng `mock` khi chạy thử.
