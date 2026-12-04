---
name: namse-session-cleanup
description: Dọn đoạn chat (session) DeepSeek Harness còn nằm trên ổ đĩa sau khi archive hoặc gỡ workspace. Dùng khi người dùng muốn xoá chat, dọn rác, giải phóng dung lượng của DSH.
---

# Dọn session DeepSeek Harness

1. Luôn gọi `namse_session_scan` trước. Trình bày kết quả thành bảng ngắn: tiêu đề, loại, dung lượng, ngày.
   - `archived`: đã Archive trong giao diện.
   - `ungrouped`: workspace của nó đã bị gỡ (hiện ở mục "Ungrouped").
   - `blank`: session trống, chưa có tin nhắn.
   - `subagent`: session con do agent tạo ra để làm việc phụ.
   - `in-workspace` / `protected`: không dọn được. Muốn xoá chat còn trong workspace thì người dùng Archive nó trên giao diện trước.
2. Hỏi người dùng muốn dọn những session nào. Không tự chọn hết thay họ.
3. Gọi `namse_session_trash` với đúng các id đã chọn. Tool sẽ tự hỏi xác nhận lần cuối và chuyển vào Recycle Bin.
4. Báo kết quả. Nhắc người dùng khởi động lại DeepSeek Harness để danh sách chat cập nhật.

Không bao giờ xoá thư mục dự án (code) của workspace. Nếu scan báo thư mục dự án còn sót, chỉ thông báo đường dẫn để người dùng tự quyết.
