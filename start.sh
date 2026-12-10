#!/bin/bash
# ============================================================
# NoctOwl — Single-Command Full Stack Launcher
# Usage:  ./start.sh [--no-mobile] [--no-build] [--help]
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NO_MOBILE=false
NO_BUILD=false
EXPO_PID=""

# ── Colours ────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

info()    { echo -e "${CYAN}[noctowl]${RESET} $*"; }
success() { echo -e "${GREEN}[noctowl]${RESET} $*"; }
warn()    { echo -e "${YELLOW}[noctowl]${RESET} $*" >&2; }
error()   { echo -e "${RED}[noctowl] ERROR:${RESET} $*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: ./start.sh [OPTIONS]

Options:
  --no-mobile   Start Docker backend/web services only (skip Expo Metro)
  --no-build    Start Docker services without rebuilding images
  -h, --help    Show this help message
EOF
}

cleanup() {
  if [ -n "${EXPO_PID:-}" ] && kill -0 "$EXPO_PID" 2>/dev/null; then
    kill "$EXPO_PID" 2>/dev/null || true
    wait "$EXPO_PID" 2>/dev/null || true
  fi
}

on_error() {
  local exit_code=$?
  local line_no=${1:-"unknown"}
  echo -e "${RED}[noctowl] ERROR:${RESET} Launcher failed at line ${line_no} (exit code ${exit_code})." >&2
  exit "$exit_code"
}

trap cleanup EXIT INT TERM
trap 'on_error $LINENO' ERR

for arg in "$@"; do
  case "$arg" in
    --no-mobile) NO_MOBILE=true ;;
    --no-build)  NO_BUILD=true ;;
    -h|--help)   usage; exit 0 ;;
    *)           error "Unknown option '$arg'. Run './start.sh --help' for usage." ;;
  esac
done

# ── Detect LAN IP (ignore Docker bridges & loopback) ──────
detect_lan_ip() {
  local ip=""
  ip=$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") {print $(i+1); exit}}' || true)
  if [ -z "$ip" ]; then
    ip=$(ip -4 addr show scope global 2>/dev/null | awk '/inet / && $NF !~ /^(docker|br-|veth|virbr)/ {sub(/\/.*/,"",$2); print $2; exit}' || true)
  fi
  if [ -z "$ip" ]; then
    echo "localhost"
  else
    echo "$ip"
  fi
}

LAN_IP="$(detect_lan_ip)"

echo ""
echo -e "${BOLD}╔══════════════════════════════════════════════╗${RESET}"
echo -e "${BOLD}║        🦉  NoctOwl Full Stack Launcher        ║${RESET}"
echo -e "${BOLD}╚══════════════════════════════════════════════╝${RESET}"
echo ""
if [ "$LAN_IP" = "localhost" ]; then
  warn "Could not auto-detect LAN IP. Using localhost."
else
  info "LAN IP detected: ${BOLD}$LAN_IP${RESET}"
fi

# ── Prerequisites ──────────────────────────────────────────
command -v docker >/dev/null 2>&1 || error "docker not found. Install Docker first."
docker info >/dev/null 2>&1 || error "Docker daemon is not running or inaccessible. Start Docker and try again."
docker compose version >/dev/null 2>&1 || error "'docker compose' plugin is not installed."

if [ ! -f "$ROOT/.env" ]; then
  error "Missing $ROOT/.env. Copy .env.example to .env and configure required secrets first."
fi

# Load .env safely to validate required Docker Compose variables
set -a
# shellcheck disable=SC1091
source "$ROOT/.env"
set +a

MISSING_VARS=()
for var in REDIS_PASSWORD OTP_HMAC_SECRET JWT_SECRET JWT_REFRESH_SECRET; do
  if [ -z "${!var:-}" ]; then
    MISSING_VARS+=("$var")
  fi
done

if [ "${#MISSING_VARS[@]}" -gt 0 ]; then
  error "Missing required non-empty variable(s) in $ROOT/.env: ${MISSING_VARS[*]}"
fi

# Ensure LAN development origins are allowed by API CORS when using Wi-Fi without USB
if [ "$LAN_IP" != "localhost" ]; then
  BASE_CORS="${CORS_ORIGINS:-http://localhost:3000,http://localhost:3001,http://localhost:3002}"
  for origin in "http://$LAN_IP:3000" "http://$LAN_IP:3002"; do
    case ",$BASE_CORS," in
      *",$origin,"*) ;;
      *) BASE_CORS="$BASE_CORS,$origin" ;;
    esac
  done
  export CORS_ORIGINS="$BASE_CORS"
fi

# ── 1. Docker Compose Stack ────────────────────────────────
info "Starting Docker services (API · Web · AI · DB · Redis · MinIO · Observability · Valhalla)…"

COMPOSE_CMD=(docker compose -f "$ROOT/docker-compose.yml" -f "$ROOT/docker-compose.dev.yml")

if [ "$NO_BUILD" = false ]; then
  "${COMPOSE_CMD[@]}" up -d --build
else
  "${COMPOSE_CMD[@]}" up -d
fi

success "Docker stack started."

# ── 2. Wait for API health ──────────────────────────────────
info "Waiting for API to be healthy…"
MAX_WAIT=60
WAITED=0
until curl -sf "http://localhost:3000/health" >/dev/null 2>&1; do
  sleep 2
  WAITED=$((WAITED + 2))
  if [ "$WAITED" -ge "$MAX_WAIT" ]; then
    break
  fi
done

if curl -sf "http://localhost:3000/health" >/dev/null 2>&1; then
  success "API healthy."
else
  warn "API not healthy after ${MAX_WAIT}s. Check logs with: docker compose logs --tail=50 api"
fi

# ── 3. USB ADB Reverse Tunnel (if phone attached) ──────────
ADB_BIN=""
if command -v adb >/dev/null 2>&1; then
  ADB_BIN="$(command -v adb)"
elif [ -x "$HOME/Android/Sdk/platform-tools/adb" ]; then
  ADB_BIN="$HOME/Android/Sdk/platform-tools/adb"
fi

USB_TUNNEL_ACTIVE=false
if [ -n "$ADB_BIN" ]; then
  if "$ADB_BIN" devices 2>/dev/null | awk 'NR>1 && $2=="device" {found=1} END{exit !found}'; then
    if "$ADB_BIN" reverse tcp:3000 tcp:3000 >/dev/null 2>&1; then
      USB_TUNNEL_ACTIVE=true
      success "ADB reverse tunnel active (phone http://127.0.0.1:3000 → laptop :3000)."
    else
      warn "USB phone detected, but 'adb reverse tcp:3000 tcp:3000' failed."
    fi
    if [ "$NO_MOBILE" = false ]; then
      "$ADB_BIN" reverse tcp:8081 tcp:8081 >/dev/null 2>&1 || true
    fi
  fi
fi

# ── 4. Expo Mobile Dev Server ───────────────────────────────
# Prefer Wi-Fi LAN URL whenever LAN_IP is detected so the phone does NOT depend on a USB cable.
# Pass NOCTOWL_USE_USB_API=true only when explicitly testing over ADB USB loopback (127.0.0.1).
MOBILE_API_URL="http://$LAN_IP:3000"
if [ "${NOCTOWL_USE_USB_API:-false}" = "true" ] && [ "$USB_TUNNEL_ACTIVE" = true ]; then
  MOBILE_API_URL="http://127.0.0.1:3000"
fi

if [ "$NO_MOBILE" = false ]; then
  if command -v npx >/dev/null 2>&1; then
    info "Starting Expo mobile dev server (API → $MOBILE_API_URL)…"
    cd "$ROOT/apps/mobile"

    cat > "$ROOT/apps/mobile/.env.local" <<EOF
EXPO_PUBLIC_API_URL=$MOBILE_API_URL
EXPO_PUBLIC_SOCKET_URL=$MOBILE_API_URL
EOF

    EXPO_NO_TELEMETRY=1 \
    EXPO_PUBLIC_API_URL="$MOBILE_API_URL" \
    EXPO_PUBLIC_SOCKET_URL="$MOBILE_API_URL" \
    npx expo start --clear 2>&1 &
    EXPO_PID=$!
    success "Expo started (PID $EXPO_PID)."
    cd "$ROOT"
  else
    warn "npx not found — skipping Expo. Install Node.js to enable mobile dev server."
  fi
else
  info "Mobile dev server skipped (--no-mobile)."
fi

# ── 5. Summary ─────────────────────────────────────────────
echo ""
echo -e "${BOLD}╔══════════════════════════════════════════════╗${RESET}"
echo -e "${BOLD}║            🚀  Services Running              ║${RESET}"
echo -e "${BOLD}╠══════════════════════════════════════════════╣${RESET}"
echo -e "║  API (NestJS)    →  http://localhost:3000      ║"
echo -e "║  API Docs        →  http://localhost:3000/api-docs"
echo -e "║  Web (Next.js)   →  http://localhost:3002      ║"
echo -e "║  AI Service      →  http://localhost:8000      ║"
echo -e "║  Grafana         →  http://localhost:3001      ║"
echo -e "║  Prometheus      →  http://localhost:9090      ║"
echo -e "║  MinIO Console   →  http://localhost:9001      ║"
echo -e "║  Valhalla        →  http://localhost:8002      ║"
echo -e "║  Dev OTP Logs    →  docker logs -f noctowl-dev-sms"
echo -e "╠══════════════════════════════════════════════╣"
echo -e "║  LAN IP          →  ${BOLD}$LAN_IP${RESET}"
echo -e "║  Mobile API URL  →  $MOBILE_API_URL"
echo -e "${BOLD}╚══════════════════════════════════════════════╝${RESET}"
echo ""
if [ -n "$EXPO_PID" ]; then
  echo -e "${YELLOW}Press Ctrl+C to stop the Expo server.${RESET}"
fi
echo -e "${YELLOW}To stop Docker: docker compose down${RESET}"
echo ""

# ── 6. Keep alive (wait for Expo or Ctrl-C) ────────────────
if [ -n "$EXPO_PID" ]; then
  wait "$EXPO_PID" 2>/dev/null || true
fi
