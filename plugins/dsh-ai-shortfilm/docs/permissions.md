# Permissions

- **Đọc / ghi**: chỉ trong thư mục dự án `projectsRoot` (mặc định `~/ShortFilms`). Slug dự án bị giới hạn ở `[a-z0-9-]` và mọi đường dẫn được kiểm tra nằm trong `projectsRoot`. Mỗi lần dựng, plugin xoá và tạo lại `out/build/` (file tạm) của chính dự án đó. Không ghi vào `~/.dsh`.
- **Không xoá** file của người dùng: kịch bản, ảnh, giọng chỉ được thêm mới; tài sản bị từ chối vẫn giữ trên ổ. Ảnh tham chiếu nhân vật `characters/<tên>/ref.*` được thay khi bạn duyệt ảnh tham chiếu mới.
- **Tiến trình con**: `ffmpeg` (hoặc `ffmpegPath`) qua `execFile`, không qua shell, đối số là mảng, có `signal` để huỷ và timeout. Đầu vào là file trong thư mục dự án.
- **Mạng**:
  - `https://queue.fal.run` với header `Authorization: Key <FAL_KEY>`, chỉ khi bạn chọn provider `fal` **và** đồng ý mức chi phí trong hộp thoại `userQuestions`. Plugin từ chối gửi key tới bất kỳ máy chủ nào khác, kể cả khi fal trả về URL lạ.
  - Tải file kết quả từ URL `https://` mà fal trả về, **không** kèm key.
  - Ảnh tham chiếu nhân vật và ảnh cảnh (khi tạo clip) được gửi lên fal dưới dạng data URI trong yêu cầu.
  - Không gửi dữ liệu nào khác ra ngoài; không có telemetry.
- **Bí mật**: key fal chỉ nằm trong bộ nhớ. Mọi chuỗi trùng key bị thay bằng `[redacted]` trước khi ghi `provenance.jsonl`; lỗi trả về không chứa key.
- **Tiền**: mỗi lần gọi fal phải được người dùng xác nhận; có giới hạn `maxCostPerVideoUsd` mỗi dự án.
