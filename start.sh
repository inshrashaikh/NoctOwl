#!/bin/bash
# ============================================================
# NoctOwl — Full-Stack Development Launcher & Manager
# Usage:  ./start.sh [start|status|stop|restart|logs|help] [OPTIONS]
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMMAND="start"
NO_MOBILE=false
NO_BUILD=false
FOLLOW_LOGS=false
LOG_SERVICE=""
EXPO_PID=""
PID_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/noctowl"
EXPO_PID_FILE="$PID_DIR/expo.pid"

# ── Colours ────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

info()    { echo -e "${CYAN}[noctowl]${RESET} $*"; }
success() { echo -e "${GREEN}[noctowl]${RESET} $*"; }
warn()    { echo -e "${YELLOW}[noctowl]${RESET} $*" >&2; }
error()   { echo -e "${RED}[noctowl] ERROR:${RESET} $*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: ./start.sh [COMMAND] [OPTIONS]

Commands:
  start             Start the full NoctOwl development environment (default)
  status            Display container status, health checks, and service URLs
  stop              Stop script-managed Expo server and Docker containers (preserves DB volumes)
  restart           Safely stop and restart NoctOwl services
  logs [service]    Show recent logs (pass -f or --follow to stream live)
  help              Show this help message

Options:
  --no-mobile       Start Docker backend/web services only (skip Expo Metro)
  --no-build        Start Docker services without rebuilding images
  --down            Alias for 'stop'
  -f, --follow      Follow logs when using './start.sh logs'
  -h, --help        Show this help message

Examples:
  ./start.sh                    # Start all services + Expo Metro
  ./start.sh start --no-mobile  # Start backend, DB, AI, and web portal only
  ./start.sh status             # Check health endpoints & running services
  ./start.sh logs api -f        # Stream NestJS API logs
  ./start.sh stop               # Stop containers cleanly without deleting data
EOF
}

COMPOSE_CMD=(docker compose -f "$ROOT/docker-compose.yml" -f "$ROOT/docker-compose.dev.yml")

cleanup() {
  if [ -n "${EXPO_PID:-}" ] && kill -0 "$EXPO_PID" 2>/dev/null; then
    kill "$EXPO_PID" 2>/dev/null || true
    wait "$EXPO_PID" 2>/dev/null || true
    rm -f "$EXPO_PID_FILE" 2>/dev/null || true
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

# ── Argument parsing ───────────────────────────────────────
if [ $# -gt 0 ]; then
  case "$1" in
    start|status|stop|restart|logs|help)
      COMMAND="$1"
      shift
      ;;
  esac
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --no-mobile) NO_MOBILE=true ;;
    --no-build)  NO_BUILD=true ;;
    --down)      COMMAND="stop" ;;
    -f|--follow) FOLLOW_LOGS=true ;;
    -h|--help)   COMMAND="help" ;;
    -*)          error "Unknown option '$1'. Run './start.sh help' for usage." ;;
    *)
      if [ "$COMMAND" = "logs" ] && [ -z "$LOG_SERVICE" ]; then
        LOG_SERVICE="$1"
      else
        error "Unexpected argument '$1'. Run './start.sh help' for usage."
      fi
      ;;
  esac
  shift
done

if [ "$COMMAND" = "help" ]; then
  usage
  exit 0
fi

# ── Shared helpers ─────────────────────────────────────────
require_docker() {
  command -v docker >/dev/null 2>&1 || error "docker not found. Install Docker first."
  docker info >/dev/null 2>&1 || error "Docker daemon is not running or inaccessible. Start Docker and try again."
  docker compose version >/dev/null 2>&1 || error "'docker compose' plugin is not installed."
}

load_env_safely() {
  if [ ! -f "$ROOT/.env" ]; then
    error "Missing $ROOT/.env. Copy .env.example to .env and configure required variables first."
  fi

  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a

  local missing=()
  for var in POSTGRES_PASSWORD REDIS_PASSWORD OTP_HMAC_SECRET JWT_SECRET JWT_REFRESH_SECRET; do
    if [ -z "${!var:-}" ]; then
      missing+=("$var")
    fi
  done

  if [ "${#missing[@]}" -gt 0 ]; then
    error "Missing required non-empty variable(s) in $ROOT/.env: ${missing[*]}"
  fi
}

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

is_port_listening() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -tlnH "sport = :$port" 2>/dev/null | grep -q .
    return $?
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -Pn >/dev/null 2>&1
    return $?
  fi
  return 1
}

container_running() {
  local name="$1"
  docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$name"
}

check_port_conflicts() {
  local pairs=("3000:noctowl-api" "3002:noctowl-web" "5432:noctowl-postgres" "6379:noctowl-redis" "8000:noctowl-ai-service" "8002:noctowl-valhalla")
  for pair in "${pairs[@]}"; do
    local port="${pair%%:*}"
    local expected_container="${pair##*:}"
    if is_port_listening "$port" && ! container_running "$expected_container"; then
      error "Host port $port is already bound by a non-NoctOwl process (expected $expected_container). Free port $port and retry."
    fi
  done
}

wait_http() {
  local url="$1"
  local max_wait="${2:-60}"
  local waited=0

  until curl -sf "$url" >/dev/null 2>&1; do
    sleep 2
    waited=$((waited + 2))
    if [ "$waited" -ge "$max_wait" ]; then
      return 1
    fi
  done
  return 0
}

wait_postgres() {
  local max_wait="${1:-45}"
  local waited=0
  local pg_user="${POSTGRES_USER:-noctowl}"
  local pg_db="${POSTGRES_DB:-noctowl}"

  until "${COMPOSE_CMD[@]}" exec -T postgres pg_isready -U "$pg_user" -d "$pg_db" >/dev/null 2>&1; do
    sleep 2
    waited=$((waited + 2))
    if [ "$waited" -ge "$max_wait" ]; then
      return 1
    fi
  done
  return 0
}

stop_managed_expo() {
  if [ -f "$EXPO_PID_FILE" ]; then
    local saved_pid
    saved_pid="$(cat "$EXPO_PID_FILE" 2>/dev/null || true)"
    if [ -n "$saved_pid" ] && kill -0 "$saved_pid" 2>/dev/null; then
      local proc_cmd
      proc_cmd="$(ps -p "$saved_pid" -o args= 2>/dev/null || true)"
      if [[ "$proc_cmd" == *"expo"* ]] || [[ "$proc_cmd" == *"node"* ]]; then
        info "Stopping script-managed Expo server (PID $saved_pid)…"
        kill "$saved_pid" 2>/dev/null || true
        wait "$saved_pid" 2>/dev/null || true
      fi
    fi
    rm -f "$EXPO_PID_FILE"
  fi
}

print_status() {
  require_docker
  local lan_ip
  lan_ip="$(detect_lan_ip)"

  echo ""
  echo -e "${BOLD}NoctOwl Service Status${RESET}"
  echo "--------------------------------------------------------"
  "${COMPOSE_CMD[@]}" ps || true
  echo ""
  echo -e "${BOLD}Health Endpoints${RESET}"
  if curl -sf "http://127.0.0.1:3000/health/ready" >/dev/null 2>&1; then
    success "API (/health/ready):    UP (http://localhost:3000)"
  else
    warn "API (/health/ready):    DOWN or warming up"
  fi
  if curl -sf "http://127.0.0.1:3002/api/health" >/dev/null 2>&1; then
    success "Web (/api/health):      UP (http://localhost:3002/guardian)"
  else
    warn "Web (/api/health):      DOWN or warming up"
  fi
  if curl -sf "http://127.0.0.1:8000/health" >/dev/null 2>&1; then
    success "AI Service (/health):   UP (http://localhost:8000)"
  else
    warn "AI Service (/health):   DOWN or warming up"
  fi
  if is_port_listening 8002; then
    success "Valhalla (:8002):       LISTENING"
  else
    warn "Valhalla (:8002):       NOT LISTENING"
  fi

  if [ -f "$EXPO_PID_FILE" ]; then
    local saved_pid
    saved_pid="$(cat "$EXPO_PID_FILE" 2>/dev/null || true)"
    if [ -n "$saved_pid" ] && kill -0 "$saved_pid" 2>/dev/null; then
      success "Expo Metro (script):    RUNNING (PID $saved_pid, port 8081)"
    else
      info "Expo Metro (script):    NOT RUNNING (stale pid cleaned)"
      rm -f "$EXPO_PID_FILE"
    fi
  elif is_port_listening 8081; then
    info "Expo Metro (:8081):     LISTENING (external session)"
  else
    info "Expo Metro (:8081):     NOT RUNNING"
  fi

  echo ""
  info "Detected LAN IPv4: $lan_ip"
  if [ "$lan_ip" != "localhost" ]; then
    info "Guardian Web LAN URL: http://$lan_ip:3002/guardian"
  fi
}

do_stop() {
  require_docker
  stop_managed_expo
  info "Stopping NoctOwl Docker containers (database volumes preserved)…"
  "${COMPOSE_CMD[@]}" down --remove-orphans
  success "NoctOwl stopped cleanly."
}

do_logs() {
  require_docker
  local args=(logs --tail=60)
  if [ "$FOLLOW_LOGS" = true ]; then
    args+=(-f)
  fi
  if [ -n "$LOG_SERVICE" ]; then
    "${COMPOSE_CMD[@]}" "${args[@]}" "$LOG_SERVICE"
  else
    "${COMPOSE_CMD[@]}" "${args[@]}"
  fi
}

do_start() {
  require_docker
  command -v curl >/dev/null 2>&1 || error "curl not found. Install curl to enable readiness checks."
  load_env_safely
  check_port_conflicts

  local lan_ip
  lan_ip="$(detect_lan_ip)"

  echo ""
  echo -e "${BOLD}╔══════════════════════════════════════════════════════╗${RESET}"
  echo -e "${BOLD}║          🦉  NoctOwl Full Stack Launcher             ║${RESET}"
  echo -e "${BOLD}╚══════════════════════════════════════════════════════╝${RESET}"
  echo ""
  if [ "$lan_ip" = "localhost" ]; then
    warn "Could not auto-detect LAN IP. Using localhost."
  else
    info "LAN IPv4 detected: ${BOLD}$lan_ip${RESET}"
  fi

  # Ensure LAN development origins & Web Socket.IO URL work over Wi-Fi without USB
  if [ "$lan_ip" != "localhost" ]; then
    local base_cors="${CORS_ORIGINS:-http://localhost:3000,http://localhost:3001,http://localhost:3002}"
    for origin in "http://$lan_ip:3000" "http://$lan_ip:3002"; do
      case ",$base_cors," in
        *",$origin,"*) ;;
        *) base_cors="$base_cors,$origin" ;;
      esac
    done
    export CORS_ORIGINS="$base_cors"
    export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://$lan_ip:3000}"
    export NEXT_PUBLIC_SOCKET_URL="${NEXT_PUBLIC_SOCKET_URL:-http://$lan_ip:3000}"
  fi
  export ALLOW_INSECURE_COOKIES="${ALLOW_INSECURE_COOKIES:-true}"

  # ── 1. Ordered infrastructure startup: Postgres & Redis first ──
  info "Starting core data services (PostgreSQL/PostGIS & Redis)…"
  "${COMPOSE_CMD[@]}" up -d postgres redis
  info "Waiting for PostgreSQL readiness…"
  if wait_postgres 45; then
    success "PostgreSQL/PostGIS is ready."
  else
    error "PostgreSQL did not become ready within 45s. Inspect: ./start.sh logs postgres"
  fi

  # ── 2. Start remaining application & observability services ──
  info "Starting NoctOwl services (API · Web · AI · Valhalla · MinIO · Observability)…"
  if [ "$NO_BUILD" = false ]; then
    "${COMPOSE_CMD[@]}" up -d --build
  else
    "${COMPOSE_CMD[@]}" up -d
  fi

  # ── 3. Verify service health endpoints ─────────────────────
  info "Verifying API readiness (/health/ready)…"
  if wait_http "http://127.0.0.1:3000/health/ready" 75; then
    success "API ready (Postgres, Redis & migrations healthy)."
  else
    warn "API not ready after 75s. Inspect: ./start.sh logs api"
  fi

  info "Verifying Web Portal readiness (/api/health)…"
  if wait_http "http://127.0.0.1:3002/api/health" 45; then
    success "Web Portal ready."
  else
    warn "Web Portal not ready after 45s. Inspect: ./start.sh logs web"
  fi

  if wait_http "http://127.0.0.1:8000/health" 20; then
    success "AI Risk Service ready."
  else
    warn "AI Risk Service still warming up. Inspect: ./start.sh logs ai-service"
  fi

  # ── 4. USB ADB Reverse Tunnel (when physical phone attached) ─
  local adb_bin=""
  if command -v adb >/dev/null 2>&1; then
    adb_bin="$(command -v adb)"
  elif [ -x "$HOME/Android/Sdk/platform-tools/adb" ]; then
    adb_bin="$HOME/Android/Sdk/platform-tools/adb"
  fi

  local usb_tunnel_active=false
  if [ -n "$adb_bin" ]; then
    if "$adb_bin" devices 2>/dev/null | awk 'NR>1 && $2=="device" {found=1} END{exit !found}'; then
      if "$adb_bin" reverse tcp:3000 tcp:3000 >/dev/null 2>&1; then
        usb_tunnel_active=true
        success "ADB reverse tunnel active (phone http://127.0.0.1:3000 → laptop :3000)."
      else
        warn "USB phone detected, but 'adb reverse tcp:3000 tcp:3000' failed."
      fi
      if [ "$NO_MOBILE" = false ]; then
        "$adb_bin" reverse tcp:8081 tcp:8081 >/dev/null 2>&1 || true
      fi
    fi
  fi

  # ── 5. Expo Mobile Dev Server ─────────────────────────────
  local mobile_api_url="http://$lan_ip:3000"
  if [ "${NOCTOWL_USE_USB_API:-false}" = "true" ] && [ "$usb_tunnel_active" = true ]; then
    mobile_api_url="http://127.0.0.1:3000"
  fi

  if [ -d "$ROOT/apps/mobile" ]; then
    cat > "$ROOT/apps/mobile/.env.local" <<EOF
EXPO_PUBLIC_API_URL=$mobile_api_url
EXPO_PUBLIC_SOCKET_URL=$mobile_api_url
EOF
  fi

  if [ "$NO_MOBILE" = false ]; then
    if command -v npx >/dev/null 2>&1; then
      if is_port_listening 8081; then
        warn "Port 8081 is already listening; skipping duplicate Expo Metro launch."
      else
        mkdir -p "$PID_DIR"
        info "Starting Expo mobile dev server (API → $mobile_api_url)…"
        cd "$ROOT/apps/mobile"
        EXPO_NO_TELEMETRY=1 \
        EXPO_PUBLIC_API_URL="$mobile_api_url" \
        EXPO_PUBLIC_SOCKET_URL="$mobile_api_url" \
        npx expo start --clear 2>&1 &
        EXPO_PID=$!
        echo "$EXPO_PID" > "$EXPO_PID_FILE"
        success "Expo started (PID $EXPO_PID)."
        cd "$ROOT"
      fi
    else
      warn "npx not found — skipping Expo. Install Node.js to enable mobile dev server."
    fi
  else
    info "Mobile dev server skipped (--no-mobile)."
  fi

  # ── 6. Summary ─────────────────────────────────────────────
  echo ""
  echo -e "${BOLD}╔══════════════════════════════════════════════════════╗${RESET}"
  echo -e "${BOLD}║                🚀  Services Running                  ║${RESET}"
  echo -e "${BOLD}╠══════════════════════════════════════════════════════╣${RESET}"
  echo -e "║  API (NestJS)      →  http://localhost:3000"
  echo -e "║  API Docs          →  http://localhost:3000/api-docs"
  echo -e "║  Guardian Portal   →  http://localhost:3002/guardian"
  if [ "$lan_ip" != "localhost" ]; then
  echo -e "║  Guardian LAN URL  →  http://$lan_ip:3002/guardian"
  fi
  echo -e "║  Web Admin/Planner →  http://localhost:3002"
  echo -e "║  AI Risk Service   →  http://localhost:8000"
  echo -e "║  Valhalla Routing  →  http://localhost:8002"
  echo -e "║  Grafana           →  http://localhost:3001"
  echo -e "║  Prometheus        →  http://localhost:9090"
  echo -e "║  MinIO Console     →  http://localhost:9001"
  echo -e "║  Dev OTP Logs      →  ./start.sh logs dev-sms"
  echo -e "╠══════════════════════════════════════════════════════╣${RESET}"
  echo -e "║  LAN IP            →  ${BOLD}$lan_ip${RESET}"
  echo -e "║  Mobile API URL    →  $mobile_api_url"
  echo -e "${BOLD}╚══════════════════════════════════════════════════════╝${RESET}"
  echo ""
  echo -e "${CYAN}Useful commands:${RESET} ./start.sh status | ./start.sh logs [service] | ./start.sh restart | ./start.sh stop"
  if [ -n "$EXPO_PID" ]; then
    echo -e "${YELLOW}Press Ctrl+C to stop the Expo dev server (Docker stays up until './start.sh stop').${RESET}"
  fi
  echo ""

  if [ -n "$EXPO_PID" ]; then
    wait "$EXPO_PID" 2>/dev/null || true
    rm -f "$EXPO_PID_FILE" 2>/dev/null || true
  fi
}

case "$COMMAND" in
  start)   do_start ;;
  status)  print_status ;;
  stop)    do_stop ;;
  restart) do_stop; do_start ;;
  logs)    do_logs ;;
  *)       error "Unknown command '$COMMAND'. Run './start.sh help' for usage." ;;
esac
