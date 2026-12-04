# dsh-plugin

Đây là nơi **phát triển** các plugin cá nhân cho [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Mỗi plugin nằm trong một thư mục `plugins/<ten>`.

Khi một plugin đã ổn, nó được **phát hành sang repo GitHub riêng**, trong đó plugin nằm ngay ở gốc repo. Người dùng chỉ cần dán link ngắn của repo đó để cài.

| Plugin | Làm gì | Link cài |
|---|---|---|
| [dsh-session-delete](plugins/dsh-session-delete) | Thêm nút **Delete session** màu đỏ vào menu ⋯ của từng đoạn chat (chuyển vào Recycle Bin). Có thêm tool cho agent để dọn session còn sót. | https://github.com/NamSE182878/dsh-session-delete |

## Người dùng cài plugin thế nào
1. DSH → **Plugins** → cài từ Git.
2. Dán link ở cột "Link cài", ví dụ `https://github.com/NamSE182878/dsh-session-delete`.
3. Khởi động lại DSH.

**Cập nhật lên bản mới:** gỡ plugin rồi dán lại đúng link đó. Mỗi lần cài, DSH lấy code mới nhất trên GitHub.

## Quy trình của bạn (người phát triển)
**Khi phát triển,** cài plugin vào DSH trực tiếp từ thư mục trên máy. Như vậy mỗi lần sửa code chỉ cần khởi động lại DSH. Dán vào ô cài plugin:

```
link:D:\Documents\deepseek-harness\dsh-plugin\plugins\dsh-session-delete
```

**Khi đã ổn, phát hành cho người khác:**

```powershell
npm test                              # chạy test của mọi plugin
git add -A; git commit -m "..."; git push
npm run release dsh-session-delete    # đẩy plugins/dsh-session-delete sang repo riêng
```

`npm run release` dùng `git subtree split` để tách riêng thư mục plugin, giữ nguyên lịch sử commit, rồi đẩy lên repo ghi trong `repository.url` của `package.json` của plugin. Script sẽ dừng nếu thư mục plugin còn thay đổi chưa commit.

**Thêm plugin mới:**
1. Tạo thư mục `plugins/<ten-plugin>/` gồm:
   - `package.json`: khai báo `name`, `version`, `repository.url`, `dsh.bundle.patch`, và `dsh.client` nếu có giao diện;
   - `cordis.patch.yml`, `index.js`, và `client.js` nếu cần UI;
   - thư mục `tests/`.
2. Có thể tạo khung bằng plugin harness-creator: `node tools/scaffold.mjs --kind host|client|host-client --name <ten> --dest <repo>/plugins/<ten>`.
3. Tạo một repo trống trên GitHub cho plugin, rồi ghi URL của nó vào `repository.url`.
4. Thêm một dòng vào bảng ở trên.

Mỗi lần push repo này, GitHub Actions tự chạy `npm test`.

## Quy ước
- Tên gói là `@namse182878/<ten-plugin>`. Các định danh bên trong (tool, route, id) có tiền tố `namse`, để không trùng với plugin cùng tên của người khác.
- Mọi thao tác xoá hoặc thay đổi đều phải được người dùng xác nhận và phải đảo ngược được (ví dụ chuyển vào Recycle Bin).
- Không sửa file mà DSH đang giữ, như `~/.dsh/storages/workspace.json`.
