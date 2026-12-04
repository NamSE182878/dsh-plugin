# dsh-cleanup

Xoá đoạn chat trong DeepSeek Harness (DSH) cho gọn: bản thân DSH chỉ cho Archive, không cho Delete.

## 1. Nút "Delete session" trong menu ⋯
- Nằm ngay dưới **Archive session**, màu đỏ, có biểu tượng thùng rác.
- Khi bấm, một hộp thoại hiện tên đoạn chat để bạn xác nhận.
- Sau khi xác nhận, thư mục chat và file cache của nó được chuyển vào **Recycle Bin**. Đoạn chat biến mất khỏi danh sách ngay, không cần khởi động lại DSH.
- Xoá được cả chat còn nằm trong workspace, không cần Archive trước.
- Nút chỉ bị **khoá (mờ)** khi chat **đang chạy**. Nếu chat đang mở trên màn hình nhưng không chạy gì, plugin sẽ archive nó trước (DSH tự đóng chat khỏi màn hình), đợi DSH nhả khoá file, rồi mới xoá. Nếu DSH vẫn giữ chat, plugin báo lỗi và chat chỉ bị archive. Khi đó bấm Delete lại sau giây lát.

## 2. Tool cho agent (dọn hàng loạt)
| Tool | Tác động |
|---|---|
| `dsh_cleanup_scan` | Chỉ đọc. Liệt kê session trong `~/.dsh/sessions` và phân loại: archived / ungrouped / blank / subagent / in-workspace. |
| `dsh_cleanup_trash` | Quét lại, hỏi bạn xác nhận, rồi chuyển các session đã chọn vào Recycle Bin. |

Plugin kèm skill `dsh-cleanup` để hướng dẫn agent dùng hai tool này.

## Plugin không làm gì
- Không xoá thư mục dự án (code) của workspace.
- Không sửa `~/.dsh/storages/workspace.json`. Id của chat đã xoá có thể vẫn còn trong file này, nhưng DSH chỉ hiển thị những session còn tồn tại trên ổ đĩa.
- Không xoá vĩnh viễn. Mọi thứ khôi phục được từ Recycle Bin.
- Không xoá các session subagent con của chat bị xoá. Dùng `dsh_cleanup_scan` để dọn chúng sau.

## Cách hoạt động
| File | Vai trò |
|---|---|
| `client.js` | Đăng ký mục menu qua `ctx.contextMenus.register({ target: 'session', danger: true })`, hiện hộp thoại trong slot `shell.overlay`, gọi `POST api/dsh-cleanup.delete`, rồi gọi `ctx.sessions.refresh()`. |
| `index.js` + `src/route.js` | Đăng ký route bằng `ctx.connection.fetch.register`. Route lấy vị trí chat từ `ctx.sessionPersistence.stat(id)`, kiểm tra vị trí đó nằm trong `~/.dsh/sessions`, rồi chuyển vào Recycle Bin. |
| `src/scan.js`, `src/tools.js`, `src/trash.js` | Quét, tool cho agent, và thao tác chuyển vào Recycle Bin. |

## Kiểm thử
```powershell
npm test
```
Có 14 test, chạy trên một thư mục `.dsh` giả lập.
