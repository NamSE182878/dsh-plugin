---
name: film-tiktok-compliance
description: Kiểm tra pháp lý Việt Nam (AI, quyền tác giả, gắn nhãn) và chính sách TikTok trước khi đăng phim ngắn AI, chạy namse_film_compliance_check và checklist đăng. Dùng khi chuẩn bị đăng, hỏi về kiếm tiền, bản quyền, nhãn AI hoặc khi compliance báo chặn.
---

# Tuân thủ pháp lý & chính sách TikTok

> ⚠️ **Đây không phải tư vấn pháp lý.** Thông tin dưới đây tổng hợp từ nguồn công khai (đa phần là bài phân tích, không phải văn bản gốc). Người dùng cần **tự kiểm tra lại trên trang chính thức** trước khi kiếm tiền, đặc biệt các điểm có dấu ⚠️. Luôn nói rõ điều này khi trả lời câu hỏi pháp lý.

## Bảng tóm tắt

| # | Quy định | Ý nghĩa | Plugin xử lý |
|---|---|---|---|
| 1 | **Luật SHTT sửa đổi 2025** (hiệu lực 1/4/2026) + **NĐ 134/2026**: AI không phải tác giả; sản phẩm hoàn toàn do AI tạo ra không được bảo hộ; chỉ được bảo hộ khi có đóng góp sáng tạo đáng kể của con người | Việc người dùng sửa kịch bản, thiết kế nhân vật, chọn và duyệt cảnh là bằng chứng quyền tác giả | `provenance.jsonl` ghi mọi lần sửa kịch bản (diff), duyệt/từ chối, đổi prompt |
| 2 | **Luật Trí tuệ nhân tạo 134/2025/QH15** + **NĐ 142/2026** (Điều 18, hiệu lực 1/5/2026): phải gắn nhãn video/âm thanh AI mô phỏng ngoại hình hoặc giọng người thật, hoặc tái hiện sự kiện thực tế | Nhân vật hư cấu vẫn nên gắn nhãn | Video mặc định có dòng "Nội dung tạo bởi AI"; cấm mặt và giọng người thật, cấm clone giọng |
| 3 | **TikTok**: bắt buộc bật nhãn "AI-generated"; nội dung không nguyên bản bị loại khỏi kiếm tiền | Luôn bật nhãn AI khi đăng, không reup | Checklist đăng |
| 4 | **Creator Rewards** (trả tiền theo view) chưa mở cho VN ⚠️ | Kiếm tiền qua quà LIVE, TikTok Shop Affiliate, hợp tác nhãn hàng | — |
| 5 | **NĐ 147/2024**: tài khoản mạng xã hội phải xác thực bằng SĐT VN | Dùng tài khoản chính chủ, đã xác thực | Checklist đăng |
| 6 | **Quyền thương mại của công cụ AI**: gói miễn phí thường không cho dùng thương mại | Dùng API trả phí (fal) với model gắn nhãn "Commercial use" | Mỗi tài sản ghi `model`, `commercialUse`; compliance chặn nếu `false` hoặc không rõ |
| 7 | **Nhạc có bản quyền** làm video bị tắt tiếng hoặc không được kiếm tiền | Thêm nhạc trên TikTok từ Commercial Music Library | Mặc định không ghép nhạc vào file |
| 8 | **Thuế** TNCN với thu nhập TikTok ⚠️ | Hỏi kế toán khi có thu nhập đều | — |

**Tuyệt đối tránh:** nhân vật giống người thật hoặc người nổi tiếng; nhân vật hay thế giới của phim, anime, game có sẵn; logo và thương hiệu; giọng nhái người thật; dùng cảnh phim thật; 9router hay mọi cách biến gói subscription (ChatGPT…) thành API (vi phạm điều khoản, có thể bị khoá tài khoản).

## Chạy kiểm tra

1. Gọi `namse_film_compliance_check`. Tool **chặn** khi:
   - tài sản thiếu nguồn, hoặc `commercialUse` sai/không rõ;
   - tài sản từ provider `mock` (bản thử);
   - nhạc không rõ nguồn;
   - thiếu nhãn AI trong video;
   - kịch bản, prompt hoặc caption có từ trong `blockedTerms`;
   - giọng không thuộc danh sách voice preset (chống clone), **trừ** giọng tự thu (`source: self-recorded`) mà người dùng đã xác nhận là giọng của chính mình.
2. Trình bày từng lỗi kèm cách sửa cụ thể (tạo lại tài sản bằng model commercial, bỏ nhạc, sửa câu chứa từ bị chặn…). **Không lách**: không sửa provenance bằng tay, không đổi `commercialUse` khi chưa kiểm chứng.
3. Khi đạt, gọi `namse_film_publish_pack` để tạo caption, hashtag và checklist trong `publish/`.

## Checklist khi đăng (người dùng tự làm trên TikTok)

- [ ] Đăng bằng **tài khoản chính chủ, đã xác thực SĐT VN** (NĐ 147/2024).
- [ ] **Bật nhãn "AI-generated"** của TikTok (trong cài đặt bài đăng), ngoài dòng nhãn đã có trong video.
- [ ] Dùng `out/video_novoice_music.mp4` hoặc `out/video.mp4`; nếu thêm nhạc thì **chỉ chọn từ Commercial Music Library**.
- [ ] Caption không nhắc tên người thật, thương hiệu, IP có sẵn; không gây hiểu nhầm là sự kiện thật.
- [ ] Video là nội dung nguyên bản, không reup, không ghép cảnh phim thật.
- [ ] Giữ lại thư mục dự án và `provenance.jsonl` làm bằng chứng quyền tác giả.
- [ ] Kiểm tra lại các điểm ⚠️ (Creator Rewards cho VN, thuế) trên trang chính thức.

## Nguồn

- TikTok Creator Rewards: https://www.tiktok.com/creator-academy/article/creator-rewards-program ; https://contentmonetizing.com/en/tiktok-monetization-countries/
- TikTok AI & tính nguyên bản: https://monetizednow.com/ai-tiktok-content-monetization ; https://www.lilachbullock.com/ai-generated-videos-monetised-tiktok/
- Quyền tác giả & AI tại VN: https://thuvienphapluat.vn/chinh-sach-phap-luat-moi/vn/ho-tro-phap-luat/chinh-sach-moi/100367/ai-khong-phai-chu-the-quyen-so-huu-tri-tue-luat-sua-doi-luat-so-huu-tri-tue-2025 ; https://baochinhphu.vn/dieu-kien-de-tac-pham-do-ai-ho-tro-tao-ra-duoc-phap-luat-bao-ho-quyen-tac-gia-102260415163902936.htm
- Gắn nhãn AI: https://plo.vn/huong-dan-moi-ve-viec-gan-nhan-nhan-biet-noi-dung-do-ai-tao-ra-post907577.html ; https://luatvietnam.vn/tin-van-ban-moi/tu-01-5-2026-noi-dung-ai-gia-giong-noi-hinh-anh-nguoi-that-phai-gan-nhan-186-108844-article.html
- NĐ 147/2024: https://luatvietnam.vn/tin-van-ban-moi/tu-25-12-2024-tai-khoan-mang-xa-hoi-da-xac-thuc-bang-so-dien-thoai-moi-duoc-dang-bai-186-99855-article.html
- 9router/subscription: https://braindetox.kr/en/posts/subscription_as_api_proxy.html ; https://qcode.cc/en/codex-account-ban-guide
- fal (giá, model): https://fal.ai/pricing ; https://fal.ai/models/fal-ai/kling-video/lipsync/audio-to-video ; https://fal.ai/models/mirelo-ai/sfx-v1.5/video-to-audio ; https://fal.ai/models/fal-ai/mmaudio-v2
