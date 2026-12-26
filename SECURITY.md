# Security Policy

**TGCloud Drive** is designed around a **BYO-Account (Bring Your Own Account)** zero-custody architecture.

## Architectural Security Guarantees

1. **Zero Server Custody of Files or Sessions:**
   - All MTProto handshakes, `StringSession` keys, file chunking, optional client-side `AES-256-GCM` encryption (`PBKDF2` SHA-256, 250,000 iterations), uploads, and downloads execute 100% inside the user's browser via GramJS.
   - Folder-to-ZIP packaging (`fflate`), SHA-256 duplicate hashing, and in-site PDF rendering (`pdfjs-dist` with memory decryption when E2EE is enabled) run 100% client-side with zero server CPU or disk buffering.
   - IndexedDB v2 manifest caches and local manifest snapshots stay strictly in the user's browser, while synchronized manifests (`tgcloud_manifest.json` v2) reside pinned inside the user's private Telegram Vault channel.
   - The backend server (`server/`) never receives, inspects, decrypts, buffers, or persists user files, sessions, or vault manifests.
2. **Strict WebSocket Bridge Allowlist & Origin Verification (`/tg-ws`):**
   - When optional SOCKS5 Bridge Mode is enabled, `WS /tg-ws?target=...` strictly rejects any target URL that does not match:
     `^wss://[a-z0-9-]+\.web\.telegram\.org(:443)?/apiws(_test)?$`
   - When `WS_BRIDGE_ALLOWED_ORIGINS` is set, WebSocket upgrade requests whose `Origin` header is missing or not listed are rejected with `HTTP 403 Forbidden`.
   - All non-matching WebSocket upgrade requests are rejected with `HTTP 403 Forbidden`.
   - Connections use `socks5h://` so DNS resolution happens remotely via the configured proxy rather than locally.
3. **Bot Admin Allowlist (`BOT_ADMIN_IDS`):**
   - The optional companion bot (`bot/`) ignores non-private updates (including channel posts) and rejects updates from any Telegram user ID not explicitly listed in `BOT_ADMIN_IDS`.
4. **HTTPS Requirement in Production:**
   - Deploy behind an HTTPS reverse proxy (Caddy or Nginx) for public or non-localhost Linux server access. Modern browsers restrict **Service Workers** (Range video/audio streaming and large-file download fallback), **Web Crypto API** (`crypto.subtle` E2EE & SHA-256 hashing), and the **File System Access API** to secure contexts (`https://` or `http://localhost`).

## Deployment Best Practices

- Never commit `.env`, `*.session`, `*.sqlite`, or `*.db` files to version control.
- Configure `WS_BRIDGE_ALLOWED_ORIGINS` to your production origin (e.g. `https://drive.example.com`) when exposing port 3000/443 publicly.
- Restrict access to your server ports (`3000` should only be exposed directly behind your reverse proxy or firewall when using HTTPS).
- Keep your `TG_BOT_TOKEN`, `TG_API_HASH`, and E2EE passphrases secret. If a token is leaked, revoke it immediately via `@BotFather` or `my.telegram.org`.

## Reporting a Vulnerability

If you discover a security issue, please open a private security advisory on GitHub rather than posting exploit details in a public issue.
