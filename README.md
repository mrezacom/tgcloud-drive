# TGCloud Drive

> **Self-hosted, zero-server-intermediary personal cloud storage powered by your own Telegram account (BYO-Account)** — featuring a bilingual RTL/LTR Web Drive (`fa` / `en`), client-side `AES-256-GCM` encryption, seekable HTTP Range media streaming, and a synchronized Telegram Bot Management Panel.
>
> **Developed by Reza**

---

## Architecture & BYO-Account Security Model

- **Bring Your Own Account (BYO-Account):** Every user signs in directly with their own Telegram account (QR Code or Phone + OTP + 2FA) using their own `api_id` / `api_hash` (optionally pre-filled via `.env` or entered in the browser).
- **100% Browser-Side MTProto:** Session keys (`StringSession`), file chunking (up to 2 GB standard / 4 GB Telegram Premium), optional Zero-Knowledge `AES-256-GCM` encryption, parallel uploads, and direct-to-disk / Service Worker streaming run completely inside your browser via **GramJS** (`telegram`).
- **Zero Server Custody:** The Node.js server (`server/`) never touches, buffers, decrypts, or stores user files, sessions, or metadata.
- **Self-Contained Vault Manifest:** Your virtual directory tree (`tgcloud_manifest.json`) is stored and pinned in your private `TGCloud Vault` Telegram channel (or Saved Messages), cached locally in IndexedDB for instant loads.
- **Dual-Mode Transport:**
  - **Direct Mode (Default on Linux):** Browser connects straight to `wss://*.web.telegram.org/apiws`. Zero Telegram traffic passes through your server.
  - **Blind SOCKS5 Bridge Mode (Optional):** Browser still performs 100% of MTProto encryption locally; `WS /tg-ws` strictly forwards raw encrypted frames to allowlisted Telegram endpoints over `socks5h://`.
- **Companion Telegram Bot (`bot/`):** Lets whitelisted admins (`BOT_ADMIN_IDS`) browse, search, upload/forward (via native `copyMessage`, zero server bandwidth), download, organize, star, and trash files right from Telegram—staying synchronized with the same pinned `tgcloud_manifest.json`.

---

## Prerequisites

- **Linux Server (x86_64 or ARM64)** with **Docker Engine** and **Docker Compose v2** (`docker compose version`)
- **Telegram API Credentials (`api_id` & `api_hash`):** Obtained from [https://my.telegram.org](https://my.telegram.org) → *API development tools* (can be left empty in `.env` so each user enters their own in the login UI)
- *(Optional)* **Telegram Bot Token:** From [@BotFather](https://t.me/BotFather) if you want the Telegram Bot Management Panel (`tgcloud-bot`)
- *(Optional)* **Domain + DNS A/AAAA record:** Recommended for automatic HTTPS via Caddy or Nginx

---

## Quick Start on Linux Server

### 1. Clone & Configure Environment
```bash
git clone <your-repo-url> tg-cloud-drive
cd tg-cloud-drive
cp .env.example .env
```

Edit `.env` according to your deployment:
```env
PORT=3000

# Optional: pre-fill API credentials from https://my.telegram.org (or leave empty for BYO-Account UI input)
TG_API_ID=
TG_API_HASH=

# Disabled by default on direct Linux servers
SOCKS5_ENABLED=false
SOCKS5_HOST=127.0.0.1
SOCKS5_PORT=10808
SOCKS5_USER=
SOCKS5_PASS=

# Optional Telegram Bot Panel
BOT_ENABLED=true
TG_BOT_TOKEN=
TG_VAULT_CHANNEL_ID=
BOT_ADMIN_IDS=
BOT_DEFAULT_LANG=en
WEBAPP_URL=
```

### 2. Build & Start Containers
```bash
docker compose -f docker/docker-compose.yml --env-file .env up -d --build
```
- Web app listens on `http://<server-ip>:3000` (or behind HTTPS reverse proxy — see below).
- If `TG_BOT_TOKEN` is left blank, `tgcloud-bot` logs a setup notice and idles cleanly without affecting the web app.

### 3. Verify Health, Logs, Updates & Teardown
```bash
# Container status & healthcheck
docker compose -f docker/docker-compose.yml ps
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/config

# Follow live logs
docker compose -f docker/docker-compose.yml logs -f

# Pull updates and rebuild
git pull
docker compose -f docker/docker-compose.yml --env-file .env up -d --build

# Stop and remove containers
docker compose -f docker/docker-compose.yml down
```

---

## Optional: Telegram Bot Panel Setup

1. Create a bot via [@BotFather](https://t.me/BotFather) (`/newbot`) and paste its token into `TG_BOT_TOKEN`.
2. Sign in to the TGCloud Web App once to automatically create your private `TGCloud Vault` channel (or create a private channel manually).
3. Add your bot to the `TGCloud Vault` channel as an **Administrator** with these exact permissions:
   - **Post Messages**
   - **Edit Messages**
   - **Delete Messages**
   - **Pin Messages**
4. Set `TG_VAULT_CHANNEL_ID` in `.env` (format: `-100xxxxxxxxxx`, visible in the Web App under **Settings → Vault & Sync** or by forwarding a channel post to `@userinfobot`).
5. Set `BOT_ADMIN_IDS` in `.env` to your numeric Telegram user ID (comma-separated if multiple admins, e.g. `123456789,987654321`).
6. Restart the bot container:
   ```bash
   docker compose -f docker/docker-compose.yml --env-file .env up -d tgcloud-bot
   ```
7. Open your bot on Telegram and send `/start` (or forward any file to upload it straight to your Vault).

---

## Reverse Proxy & HTTPS Setup (Recommended for Production)

> **Why HTTPS matters:** Browsers require a secure context (`https://` or `http://localhost`) for **Service Workers** (seekable Range video/audio streaming and large download fallback), **Web Crypto API** (client-side `AES-256-GCM` E2EE), and the **File System Access API**. Telegram **Mini App** buttons (`WEBAPP_URL`) also require HTTPS.

### Option A: Built-in Caddy HTTPS Profile (Automatic Let's Encrypt)
An optional Caddy service is included in [docker/docker-compose.yml](docker/docker-compose.yml) using [docker/Caddyfile.example](docker/Caddyfile.example). Point your domain's DNS to your Linux server (ports `80` and `443` open), then run:
```bash
DOMAIN=drive.example.com docker compose -f docker/docker-compose.yml --env-file .env --profile https up -d --build
```
*(Tip: When using Caddy on ports 80/443, you can bind `tgcloud-drive` to localhost only or block port `3000` in UFW/iptables.)*

### Option B: Existing Nginx Reverse Proxy
Ensure WebSocket upgrades (`/tg-ws`) and streaming timeouts are enabled:
```nginx
server {
    listen 443 ssl http2;
    server_name drive.example.com;

    # ssl_certificate ...;
    # ssl_certificate_key ...;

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

---

## Security Guidance for `/tg-ws` & Optional SOCKS5 Bridge

- **`/tg-ws` Endpoint Hardening:** `server/src/socksBridge.ts` enforces a strict target regex (`^wss://[a-z0-9-]+\.web\.telegram\.org(:443)?/apiws(_test)?$`) and rejects any non-Telegram host, non-`wss://` scheme, path traversal, or query injection with `HTTP 403 Forbidden`. It cannot be used as an open proxy.
- **Enabling SOCKS5 on Linux (if needed):**
  - Keep `SOCKS5_ENABLED=false` on standard unrestricted servers.
  - If routing Telegram connections through a local/sidecar SOCKS5 proxy, set `SOCKS5_ENABLED=true`, point `SOCKS5_HOST` to your proxy service/IP (or `127.0.0.1` with `network_mode: host` / Docker bridge gateway), and verify connectivity with the built-in **Test Proxy** button (`/api/health/proxy`).

---

## Local Development (Without Docker)

```bash
npm install
npm run dev       # Starts server (:3000) + client (:5173)
npm run dev:bot   # Optional: starts Telegram Bot panel
npm run typecheck # Typecheck server, client, and bot
npm run build     # Production build across all workspaces
```

---

## Credits & License

- **Developed by Reza**
- Released under the [MIT License](LICENSE). See [SECURITY.md](SECURITY.md) for security details.
