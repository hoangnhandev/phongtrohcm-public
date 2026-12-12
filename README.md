# phongtrohcm.com

Nền tảng tìm và đăng phòng trọ đáng tin cho TP.HCM.

- Hướng dẫn cho coding agent (bắt đầu ở đây): [AGENTS.md](AGENTS.md)
- Lộ trình còn lại, quy trình, QA, deploy, prompt dán sẵn: [docs/handoff/](docs/handoff/)
- Spec giai đoạn 1: [docs/SPEC-P1.md](docs/SPEC-P1.md)
- Danh sách task gốc: [docs/TASKS-P1.md](docs/TASKS-P1.md)
- Thiết kế (token, màn hình, assets): [design/](design/)

Staging: https://<staging-url> (noindex).

Repo riêng tư. Không commit secrets: `.dev.vars`, `.env*`, `ZALO_APP_SECRET`, token Cloudflare. App ID Zalo không phải bí mật; secret chỉ đưa vào Wrangler secret / `.dev.vars` (đã gitignore).

### Thông báo tin chờ duyệt (tuỳ chọn, secret)

Khi có tin mới gửi duyệt, hệ thống gửi thông báo cho quản trị viên (fire-and-forget, không chặn việc gửi tin). Cấu hình qua `wrangler secret put` — không đưa vào `wrangler.toml`:

| Secret | Bắt buộc kèm | Ý nghĩa |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `TELEGRAM_CHAT_ID` | Gửi tin nhắn Telegram. |
| `RESEND_API_KEY` | `NOTIFY_EMAIL_TO`, `NOTIFY_EMAIL_FROM` | Gửi email qua Resend HTTP API. |

Không đặt secret nào → hệ thống bỏ qua (log debug).
