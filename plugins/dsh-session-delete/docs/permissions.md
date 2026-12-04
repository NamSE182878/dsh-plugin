# Permissions

- **Đọc**: `~/.dsh/storages/workspace.json`, `~/.dsh/storages/session_projcache/sessions/*.json`, metadata (kích thước, thời gian) của file trong `~/.dsh/sessions`. Không đọc nội dung transcript.
- **Ghi / xoá**: chỉ qua `namse_session_trash`, và chỉ sau khi người dùng chọn "Chuyển vào Recycle Bin" trong hộp thoại `userQuestions`. Mục tiêu bị giới hạn trong `~/.dsh/sessions` và `~/.dsh/storages/session_projcache/sessions`. Plugin kiểm tra bằng realpath và từ chối symlink. Thư mục nhóm (cấp workspace) còn trống sau khi dọn sẽ bị `rmdir`.
- **Tiến trình con**: `powershell.exe -NoProfile` để gọi `Microsoft.VisualBasic.FileIO.FileSystem` với tuỳ chọn SendToRecycleBin. Đường dẫn được truyền qua biến môi trường dạng JSON, không ghép chuỗi vào lệnh.
- **Mạng**: không dùng.
- **Không bao giờ**: xoá thư mục dự án, sửa workspace.json, xoá vĩnh viễn.
