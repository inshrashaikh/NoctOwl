# NoctOwl Production Deployment & Mobile Release Guide

## 1. Architecture Summary (Public HTTPS / WSS)
- **Public Edge (`noctowl-edge`)**: `nginx` terminates TLS (`:443`) and enforces HTTP->HTTPS (`:80` -> `:443`).
  - `https://<WEB_DOMAIN>/` -> `web:3000` (Next.js App Router, BFF `/api/auth/*`, `/api/proxy/*`)
  - `https://<WEB_DOMAIN>/socket.io/` -> `api:3000` (WSS `/tracking` over port `443`)
  - `https://api.<WEB_DOMAIN>/` -> `api:3000` (Mobile REST API, Socket.IO `/tracking`, Twilio webhook callbacks)
  - `/metrics` is blocked (`403`) on public `nginx` and scraped internally by `prometheus` over `noctowl-net`.
- **Internal Core (`noctowl-net`)**: `postgres` (PostGIS), `redis`, `minio`, `valhalla`, `ai-service`, `loki`, `prometheus`, `promtail`, `grafana` are **not** exposed publicly.
- **`api`, `web`, and `backup`** connect to both `noctowl-net` and `noctowl-edge` so `api` can reach Twilio, FCM, Overpass, and Sentry externally while DB/Redis remain isolated.

---

## 2. Production Host Setup

1. **DNS & TLS Certificates**
   - Point `<WEB_DOMAIN>` and `api.<WEB_DOMAIN>` (A / AAAA records) to your host IP.
   - Place TLS certificate files at `./infrastructure/nginx/certs/fullchain.pem` and `./infrastructure/nginx/certs/privkey.pem` (e.g., symlink or copy from `/etc/letsencrypt/live/<domain>/`).
   - Do **not** commit certificates to Git (`infrastructure/nginx/certs/` should remain untracked).

2. **Environment File (`.env`)**
   - Copy `.env.example` to `.env` and set strong random values for:
     - `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`, `GF_SECURITY_ADMIN_PASSWORD`
     - `JWT_SECRET`, `JWT_REFRESH_SECRET`, `OTP_HMAC_SECRET` (>=32 chars, unique)
   - Set production URLs & proxy settings:
     - `TRUST_PROXY=1`
     - `ENABLE_SWAGGER=false`
     - `ALLOW_INSECURE_COOKIES=false`
     - `CORS_ORIGINS=https://<WEB_DOMAIN>,https://api.<WEB_DOMAIN>`
     - `NEXT_PUBLIC_SOCKET_URL=https://api.<WEB_DOMAIN>` (or leave empty to share `wss://<WEB_DOMAIN>`)
   - Configure SMS, Voice & Push credentials:
     - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
     - `TWILIO_STATUS_CALLBACK_URL=https://api.<WEB_DOMAIN>/webhooks/twilio/status`
     - `FCM_SERVICE_ACCOUNT_JSON` (full service account JSON string)

3. **Start & Verify Stack**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
   ```
   - `api` entrypoint automatically applies Prisma migrations (`npx prisma migrate deploy`).
   - Run backup restore verification periodically: `./infrastructure/scripts/test-restore.sh`.

---

## 3. Production Android Release Build (HTTPS + Keystore)

Production APKs/AABs must never use `debug.keystore` or cleartext HTTP.

1. Set environment variables (never commit keystore passwords):
   ```bash
   export EXPO_PUBLIC_API_URL="https://api.<WEB_DOMAIN>"
   export EXPO_PUBLIC_SOCKET_URL="https://api.<WEB_DOMAIN>"
   export NOCTOWL_PROD_HTTPS="true"
   export NOCTOWL_LAN_CLEARTEXT="0"
   export NOCTOWL_UPLOAD_STORE_FILE="/absolute/path/to/noctowl-upload.keystore"
   export NOCTOWL_UPLOAD_STORE_PASSWORD="<store-password>"
   export NOCTOWL_UPLOAD_KEY_ALIAS="<key-alias>"
   export NOCTOWL_UPLOAD_KEY_PASSWORD="<key-password>"
   ```
2. Build signed release APK/AAB:
   ```bash
   cd apps/mobile/android
   ./gradlew bundleRelease --no-daemon   # for Google Play (.aab)
   # or ./gradlew assembleRelease --no-daemon
   ```

---

## 4. Local USB / LAN Development (Preserved)

Local development continues using `./start.sh` (`docker-compose.yml` + `docker-compose.dev.yml`), which auto-detects LAN IPv4, updates `apps/mobile/.env.local`, enables `dev-sms`, and forwards `adb reverse tcp:3000`.
