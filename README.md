# dsh-plugin

Các plugin cá nhân cho [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH), giúp dùng DSH nhanh và gọn hơn. Mỗi thư mục trong `plugins/` là một gói độc lập, cài hoặc gỡ riêng được.

| Plugin | Làm gì | Phiên bản |
|---|---|---|
| [dsh-cleanup](plugins/dsh-cleanup) | Thêm nút **Delete session** màu đỏ vào menu ⋯ của từng đoạn chat (chuyển vào Recycle Bin). Có thêm tool cho agent để dọn session còn sót. | 0.2.1 |

## Cài một plugin vào DSH
**Qua giao diện (Plugins → cài từ Git):** dán link có kèm thư mục con của plugin, ví dụ:

```
https://github.com/NamSE182878/dsh-plugin.git#path:/plugins/dsh-cleanup
```

> Không dán link gốc `https://github.com/NamSE182878/dsh-plugin.git`. Gốc repo chỉ là nơi chứa các plugin, không phải plugin, nên DSH sẽ báo "This package declares no bundle".

**Hoặc sửa tay** `~/.dsh/profiles/desktop/package.json`:

```jsonc
"dependencies": {
  "@local/dsh-cleanup": "github:NamSE182878/dsh-plugin#path:/plugins/dsh-cleanup"
},
"dsh": { "profile": { "bundles": [ /* ... */ "@local/dsh-cleanup" ] } }
```

Sau đó chạy `pnpm install` trong `~/.dsh/profiles/desktop` và khởi động lại DSH.

Nếu bạn đang có bản clone trên máy, có thể trỏ thẳng vào thư mục: `"file:D:/Documents/deepseek-harness/dsh-plugin/plugins/dsh-cleanup"`.

## Phát triển
```powershell
npm test                 # chạy test của mọi plugin
```

Thêm plugin mới:
1. Tạo thư mục `plugins/<ten-plugin>/` gồm `package.json` (khai báo `dsh.bundle.patch`, và `dsh.client` nếu có giao diện), `cordis.patch.yml`, `index.js`, có thêm `client.js` nếu cần UI, cùng thư mục `tests/`.
2. Có thể tạo khung bằng plugin harness-creator: `node tools/scaffold.mjs --kind host|client|host-client --name <ten> --dest <repo>/plugins/<ten>`.
3. Thêm một dòng vào bảng ở trên.

Mỗi lần push, GitHub Actions tự chạy `npm test`.

## Quy ước
- Tên gói là `@local/<ten-plugin>`, đặt trong `plugins/<ten-plugin>`.
- Mọi thao tác xoá hoặc thay đổi đều phải được người dùng xác nhận và phải đảo ngược được (ví dụ chuyển vào Recycle Bin).
- Không sửa file mà DSH đang giữ, như `~/.dsh/storages/workspace.json`.
