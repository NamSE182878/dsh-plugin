# dsh-session-delete

Xoá đoạn chat trong DeepSeek Harness (DSH) cho gọn: bản thân DSH chỉ cho Archive, không cho Delete.

## Cài đặt
1. DSH → **Plugins** → cài từ Git.
2. Dán link sau:
   ```
   https://github.com/NamSE182878/dsh-session-delete
   ```
3. Khởi động lại DSH.

**Cập nhật:** gỡ plugin rồi dán lại đúng link trên. Mỗi lần cài, DSH lấy bản mới nhất.

Plugin chạy trên Windows, vì việc chuyển file vào Recycle Bin dùng PowerShell.

## 1. Nút "Delete session" trong menu ⋯
- Nằm ngay dưới **Archive session**, màu đỏ, có biểu tượng thùng rác.
- Khi bấm, một hộp thoại hiện tên đoạn chat để bạn xác nhận.
- Sau khi xác nhận, thư mục chat và file cache của nó được chuyển vào **Recycle Bin**. Đoạn chat biến mất khỏi danh sách ngay, không cần khởi động lại DSH.
- Xoá được cả chat còn nằm trong workspace, không cần Archive trước.
- Nút chỉ bị **khoá (mờ)** khi chat **đang chạy**.
- Chat đang mở (hoặc đã mở trong lần chạy DSH này) thường vẫn bị DSH giữ file đến khi tắt app. Khi đó plugin:
  1. archive chat ngay, để chat biến mất khỏi danh sách và không mở lại được;
  2. ghi chat vào hàng chờ `~/.dsh/namse-session-delete/pending.json`;
  3. ở **lần mở DSH tiếp theo**, chuyển chat vào Thùng rác trước khi ai kịp mở nó.
- Muốn huỷ lệnh xoá đang chờ: **bỏ archive** chat đó trước khi khởi động lại DSH. Chat nào không còn archived sẽ được bỏ khỏi hàng chờ.

## 2. Tool cho agent (dọn hàng loạt)
| Tool | Tác động |
|---|---|
| `namse_session_scan` | Chỉ đọc. Liệt kê session trong `~/.dsh/sessions` và phân loại: archived / ungrouped / blank / subagent / in-workspace. |
| `namse_session_trash` | Quét lại, hỏi bạn xác nhận, rồi chuyển các session đã chọn vào Recycle Bin. |

Plugin kèm skill `namse-session-cleanup` để hướng dẫn agent dùng hai tool này.

## Plugin không làm gì
- Không xoá thư mục dự án (code) của workspace.
- Không sửa `~/.dsh/storages/workspace.json`. Id của chat đã xoá có thể vẫn còn trong file này, nhưng DSH chỉ hiển thị những session còn tồn tại trên ổ đĩa.
- Không xoá vĩnh viễn. Mọi thứ khôi phục được từ Recycle Bin.
- Không xoá các session subagent con của chat bị xoá. Dùng `namse_session_scan` để dọn chúng sau.

## Cách hoạt động
| File | Vai trò |
|---|---|
| `client.js` | Đăng ký mục menu qua `ctx.contextMenus.register({ target: 'session', danger: true })`, hiện hộp thoại trong slot `shell.overlay`, gọi `POST api/namse182878-session-delete.delete`, rồi gọi `ctx.sessions.refresh()`. |
| `index.js` + `src/route.js` | Đăng ký route bằng `ctx.connection.fetch.register`. Route lấy vị trí chat từ `ctx.sessionPersistence.stat(id)`, kiểm tra vị trí đó nằm trong `~/.dsh/sessions`, rồi chuyển vào Recycle Bin. |
| `src/scan.js`, `src/tools.js`, `src/trash.js` | Quét, tool cho agent, và thao tác chuyển vào Recycle Bin. |

## Kiểm thử
```powershell
npm test
```
Có 21 test, chạy trên một thư mục `.dsh` giả lập.

Mã nguồn được phát triển trong [NamSE182878/dsh-plugin](https://github.com/NamSE182878/dsh-plugin), và được tự động tách sang repo này mỗi lần phát hành.
