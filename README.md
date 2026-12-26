<p align="center">
  <img src="assets/logo-banner.png" alt="TGCloud Drive — The Cut Cloud Poster" width="100%" />
</p>

<p align="center">
  <img src="assets/logo.svg" alt="The Cut Cloud Mark" width="44" />
</p>

<h1 align="center">TGCloud Drive</h1>

<p align="center">
  <strong>Self-hosted, zero-server-custody personal cloud drive powered directly by your own Telegram account (BYO-Account).</strong><br/>
  <sub>Up to 2 GB per file (4 GB with Telegram Premium) • Client-side AES-256-GCM E2EE • Seekable Range Streaming • Inline PDF Reader • Live 2-Way Bot & Mini App</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/MTProto-Browser%20Direct%20(GramJS)-2AABEE?style=flat-square&logo=telegram&logoColor=white" alt="MTProto Browser Direct" />
  <img src="https://img.shields.io/badge/Encryption-AES--256--GCM%20E2EE-10B981?style=flat-square" alt="AES-256-GCM E2EE" />
  <img src="https://img.shields.io/badge/Docker-Node%2022%20Alpine-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Ready" />
  <img src="https://img.shields.io/badge/UI-Bilingual%20FA%20(RTL)%20%2F%20EN%20(LTR)-6366F1?style=flat-square" alt="Bilingual FA/EN" />
  <img src="https://img.shields.io/badge/License-MIT-slate?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="#why-tgcloud-drive">Why TGCloud?</a> •
  <a href="#features-at-a-glance">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#quick-start-on-linux-server">Quick Start</a> •
  <a href="#telegram-bot--mini-app-setup">Telegram Bot &amp; Mini App</a> •
  <a href="#https-reverse-proxy--security">HTTPS &amp; Security</a>
</p>

<div align="center">
  <sub><strong>Developed by Reza (with AI collaboration)</strong></sub><br/>
  <sub>فضای ابری شخصی و نامحدود روی تلگرام — اجرای کامل رمزنگاری، آپلود/دانلود و استریم در مرورگر بدون نگهداری فایل یا سشن روی سرور، همراه با ربات مدیریت و مینی‌اپ هماهنگ</sub>
</div>

---

## Why TGCloud Drive?

Most "Telegram Drive" projects either force you to share a single Bot API (`50 MB` / `20 MB` HTTP ceiling) or proxy every byte of your private files through a backend server. **TGCloud Drive flips that model:**

| Capability | Typical Bot / Proxy Wrappers | **TGCloud Drive (BYO-Account)** |
|---|---|---|
| **Server File & Session Custody** | Files/tokens pass through backend | **Zero server custody** — MTProto runs 100% in your browser |
| **Max File Size** | `20–50 MB` (HTTP Bot API limit) | **`2 GB` free / `4 GB` Telegram Premium** |
| **Zero-Knowledge Encryption** | Rarely supported | **Optional chunked `AES-256-GCM`** (`PBKDF2` 250k) in Web Crypto |
| **Video & Audio Playback** | Wait for full file download | **Instant seekable HTTP Range streaming** via Service Worker |
| **Telegram Bot Integration** | Separate database | **Live 2-way sync** with zero-bandwidth `copyMessage` |
| **Network Flexibility** | Single path | **Direct MTProto** + optional hardened **Blind SOCKS5 Bridge** |

---

## Features at a Glance

### Storage, Organization & Productivity
- **Virtual Drive on Telegram (`tgcloud_manifest.json` v2):** Hierarchical folders, breadcrumbs, Grid & List views, drag-and-drop folders/files, and instant local **IndexedDB** hydration (`v1` vaults migrate automatically).
- **Folder Colors & Multi-Tag System:** Tag files with multi-label chips and assign 8 high-contrast **Folder Colors**—synced cleanly between the Web Drive and Telegram Bot.
- **Multi-Facet Search & Presets (`Ctrl/Cmd + K`):** Filter across the entire Vault by keyword, file category (`video`, `image`, `audio`, `document`, `archive`, `encrypted`), size (`minMB`/`maxMB`), upload date range, and `AND`/`OR` multi-tag rules with saved filter presets.
- **Client-Side Folder-to-ZIP Archiver (`fflate`):** Package nested folders into `.zip` downloads completely inside the browser (`Deflate` for compressible files, zero-CPU `STORE` mode for already-compressed media, plus E2EE decryption when unlocked).
- **Auto-Sort Rules Engine:** Define rules by file type and min/max size to route new Web & Bot uploads into folders automatically—or run a **Dry-Run Preview** across existing files first.

### Preview Studio, Versioning & Data Safety
- **Dedicated In-Site PDF Reader (`pdfjs-dist`):** Inspect multi-page PDFs inline without forced downloads—complete with zoom, page controls, document outline, full-text search, Range loading, and in-memory E2EE decryption.
- **Seekable Media Player & Lightbox Gallery:** Watch 2 GB+ videos and listen to audio straight from Telegram with **`0.75x`–`2x` playback speed**, **per-file persisted Resume position**, and keyboard photo gallery navigation.
- **Duplicate Finder & File Versioning:** Pre-upload `SHA-256` / name+size duplicate dialog (*Skip*, *Keep Both*, or *Add as New Version*), on-demand **Vault Duplicate Scanner**, and full version history (download or restore older Telegram `messageId` revisions).
- **Manifest Snapshots & Dry-Run JSON Backup Restore:** Automatic local snapshots before destructive changes plus 1-click JSON export/import showing added/removed file/folder deltas before restoring.
- **Memory-Safe Streaming Downloads:** Streams large files straight to disk via `FileSystemWritableFileStream` (`showSaveFilePicker`) or Service Worker `ReadableStream` without crashing browser RAM.

### Two-Way Companion Telegram Bot & Mini App
- **Live Two-Way Sync (Zero Refresh Needed):** Changes made via the Telegram Bot are automatically pulled on tab focus, every 15s, or on **Sync**, merging concurrent edits safely without overwriting Bot uploads.
- **Zero-Bandwidth Bot Operations (`bot/`):** Uses native Telegram `copyMessage` for uploads/forwards and retrievals (bypassing Bot API HTTP size limits), locked down strictly to `BOT_ADMIN_IDS`.
- **Periodic Vault & Trash Digest:** Optional Weekly or Monthly summary reports delivered to admins with active storage totals, new files, and Trash cleanup shortcuts.
- **Full Telegram Mini App Mode & Handoff:** Open the full React app inside Telegram via `WEBAPP_URL` (theme & `BackButton` synced), or click **Send to Bot & Star** to bookmark and deliver any file directly into Telegram.
- **Opt-In Bot Branding (`/branding`):** Configure bot name/bio safely via `BOT_AUTO_BRAND` / `/branding` and showcase **The Cut Cloud** logo directly in `/start`.

---

## Architecture

```mermaid
flowchart LR
    U["Browser (Web App / Mini App)<br/>GramJS MTProto + AES-256-GCM + pdfjs + fflate"]
    SW["Service Worker<br/>HTTP Range Streaming & Disk Downloads"]
    S["Minimal Node Server (:3000)<br/>Static SPA + /api/config + Strictly Allowlisted WS /tg-ws"]
    TG["Telegram Cloud / MTProto DCs<br/>Private TGCloud Vault Channel + Pinned Manifest v2"]
    B["Companion Telegram Bot (grammY)<br/>Zero-Bandwidth copyMessage + Digest + /branding"]

    U <-->|"Direct Mode (wss://*.web.telegram.org)"| TG
    U <-->|"Optional SOCKS5 Bridge Mode (Raw Encrypted Frames)"| S
    S <-->|"socks5h:// (*.web.telegram.org only)"| TG
    U --- SW
    B <-->|"Syncs Same Pinned tgcloud_manifest.json"| TG
```

- **Zero Server Custody:** `server/` never buffers, inspects, or decrypts files or user `StringSession` keys.
- **Bilingual RTL/LTR First:** Native **Persian (`fa`, RTL)** with `Vazirmatn` font and **English (`en`, LTR)** with `Inter` & `JetBrains Mono`, plus crisp Dark and Light themes.

---

## Prerequisites

- **Linux Server (`x86_64` or `ARM64`)** with **Docker Engine** and **Docker Compose v2** (`docker compose version`)
- **Telegram API Credentials (`api_id` & `api_hash`):** From [https://my.telegram.org](https://my.telegram.org) → *API development tools* (leave blank in `.env` for pure per-user browser input)
- *(Optional)* **Bot Token:** From [@BotFather](https://t.me/BotFather) for the companion bot (`tgcloud-bot`)
- *(Optional)* **Domain + DNS:** Recommended for automatic HTTPS via the built-in Caddy profile or Nginx

---

## Quick Start on Linux Server

### Option 1: 1-Command Interactive Linux Installer (`scripts/install.sh`)
```bash
curl -fsSL https://raw.githubusercontent.com/mrezacom/tgcloud-drive/main/scripts/install.sh | bash
```
Or from a local clone:
```bash
git clone https://github.com/mrezacom/tgcloud-drive.git
cd tgcloud-drive
bash scripts/install.sh
```
The installer verifies Docker & Compose v2, prompts cleanly for ports, optional API credentials, SOCKS5, Bot settings, `WEBAPP_URL`, and `WS_BRIDGE_ALLOWED_ORIGINS`, writes `.env` with `chmod 600`, validates Compose, and launches the stack.

### Option 2: Manual Setup
```bash
git clone https://github.com/mrezacom/tgcloud-drive.git
cd tgcloud-drive
cp .env.example .env
# Edit .env as needed (never commit .env)
docker compose -f docker/docker-compose.yml --env-file .env up -d --build
```

### Health, Logs, Updates & Teardown
```bash
# Container status & health endpoints
docker compose -f docker/docker-compose.yml ps
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/config

# Follow live logs
docker compose -f docker/docker-compose.yml logs -f

# Update cleanly
git pull
docker compose -f docker/docker-compose.yml --env-file .env up -d --build

# Stop containers
docker compose -f docker/docker-compose.yml down
```

---

## Telegram Bot & Mini App Setup

1. Create a bot via [@BotFather](https://t.me/BotFather) (`/newbot`) and paste its token into `TG_BOT_TOKEN` and username (without `@`) into `BOT_USERNAME` in `.env` (or in **Settings → Network** inside the Web App).
2. Sign in to the TGCloud Web App once so your private **`TGCloud Vault`** channel is automatically created (or pick an existing private channel).
3. Add your bot to `TGCloud Vault` as an **Administrator** with these exact permissions:
   - **Post Messages**
   - **Edit Messages**
   - **Delete Messages**
   - **Pin Messages**
4. Set `TG_VAULT_CHANNEL_ID` (`-100xxxxxxxxxx`) and `BOT_ADMIN_IDS` (comma-separated numeric Telegram user IDs) in `.env`.
5. *(Optional Bot Branding & "The Cut Cloud" Avatar)*
   - Leave `BOT_AUTO_BRAND=false` (default) to avoid touching an existing bot automatically, or set `BOT_AUTO_BRAND=true` (along with optional `BOT_BRAND_NAME`, `BOT_BRAND_ABOUT`, `BOT_BRAND_SHORT`).
   - Admins can apply name & bio anytime via `/branding` or **Settings → Apply Bot Branding**.
   - **Profile Picture:** Because Telegram's Bot API does not provide a `setMyPhoto` method for changing a bot's own avatar via token, run `/logo` or `/branding` in your bot chat (or open [`assets/logo.png`](assets/logo.png)) and upload that `1024×1024` image via `@BotFather` → `/setuserpic`.
6. *(Optional Telegram Mini App)* Deploy over HTTPS, set `WEBAPP_URL=https://drive.example.com` in `.env`, and configure `/setmenubutton` in `@BotFather`.
7. Start or rebuild the stack:
   ```bash
   docker compose -f docker/docker-compose.yml --env-file .env up -d --build
   ```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl / Cmd + K` | Open Command Palette (fuzzy search files, tags, folders & actions) |
| `Ctrl / Cmd + A` | Select all visible items |
| `Space` | Quick Preview selected file |
| `F2` | Rename selected file / folder |
| `Delete` | Move selection to Trash (or confirm permanent delete in Trash) |
| `Escape` | Close modal/menu or clear selection |

---

## HTTPS Reverse Proxy & Security

> **Why HTTPS matters in production:** Modern browsers restrict **Service Workers** (Range video/audio streaming & fallback large downloads), **Web Crypto API** (`AES-256-GCM` E2EE & SHA-256 hashing), and **`showSaveFilePicker`** to secure contexts (`https://` or `http://localhost`). Telegram Mini Apps also require HTTPS.

### Built-In Caddy HTTPS Profile (Automatic Let's Encrypt)
Point your domain's DNS to your Linux server (`80`/`443` open), set `WS_BRIDGE_ALLOWED_ORIGINS=https://drive.example.com`, and run:
```bash
DOMAIN=drive.example.com docker compose -f docker/docker-compose.yml --env-file .env --profile https up -d --build
```

### Existing Nginx Reverse Proxy
Ensure WebSocket upgrades (`/tg-ws`) and long timeouts are configured:
```nginx
server {
    listen 443 ssl http2;
    server_name drive.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

### Security Highlights
- **`WS /tg-ws` Allowlist & Origin Check:** Strictly rejects any target outside `^wss://[a-z0-9-]+\.web\.telegram\.org(:443)?/apiws(_test)?$` and checks `Origin` against `WS_BRIDGE_ALLOWED_ORIGINS` (returning `HTTP 403` on mismatch).
- **SOCKS5 Proxy (`socks5h://`):** Disabled (`false`) by default on direct Linux servers; when enabled, resolves DNS remotely through the proxy tunnel and exposes `/api/health/proxy` diagnostics.
- **Strict `.env` Hygiene:** `.env` stays untracked via `.gitignore` and is never included in commits or Docker images.

---

## Local Development

```bash
npm install
npm run dev        # Starts server (:3000) + client (:5173)
npm run dev:bot    # Starts companion Telegram Bot
npm run typecheck  # Runs strict TypeScript checks across server, client, and bot
npm run build      # Compiles production bundles across all workspaces
```

---

## Credits & License

- **Developed by Reza** — built in collaboration with AI.
- Brand Identity: **The Cut Cloud** ([`assets/logo.svg`](assets/logo.svg), [`assets/logo.png`](assets/logo.png), [`assets/logo-banner.png`](assets/logo-banner.png)).
- Released under the [MIT License](LICENSE). See [SECURITY.md](SECURITY.md) for full security details.
