# NoctOwl Wireless Wi-Fi LAN Development Setup (No USB Required)

Follow these steps to run NoctOwl between your laptop backend and Android phone over the same Wi-Fi network without an ADB USB tunnel.

## 1. Start Docker Compose & Backend Services on Your Laptop

```bash
./start.sh --no-build --no-mobile
```

- NestJS binds `0.0.0.0:3000` (`apps/api/src/main.ts`).
- `docker-compose.dev.yml` publishes API (`3000`), Web (`3002`), AI Service (`8000`), Valhalla (`8002`), and Dev SMS (`4567`) on the host network interface.
- `./start.sh` automatically detects your laptop's LAN IPv4 address, adds it to `CORS_ORIGINS`, and writes `apps/mobile/.env.local` with `EXPO_PUBLIC_API_URL=http://<LAN_IP>:3000` and `EXPO_PUBLIC_SOCKET_URL=http://<LAN_IP>:3000` (USB loopback `127.0.0.1` is only used if `NOCTOWL_USE_USB_API=true` is explicitly set).

## 2. Find Your Laptop's LAN IPv4 Address & Verify Firewall

```bash
ip -4 -brief addr show
curl -sf http://<LAN_IP>:3000/health
```

- On Fedora/firewalld systems, confirm TCP port `3000` (or the unprivileged port range) is open on your active Wi-Fi zone (`firewall-cmd --list-ports`).
- On UFW systems (`sudo ufw allow 3000/tcp`).

## 3. Configure Mobile Build (or Runtime IP Override)

Copy `apps/mobile/.env.example` to `apps/mobile/.env.local` and set your LAN IP:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.7:3000
EXPO_PUBLIC_SOCKET_URL=http://192.168.1.7:3000
```

- **Android Network Security:** Local LAN dev builds (`NOCTOWL_PROD_HTTPS=false`, default for local/dev APKs) select `@xml/network_security_config_lan_dev`. Production HTTPS builds set `NOCTOWL_PROD_HTTPS=true` in Gradle to enforce `@xml/network_security_config` (`cleartextTrafficPermitted="false"` except localhost).
- **If Your Laptop IP Changes Later:** Open the NoctOwl mobile app -> Login **Server URL** (or Hamburger Drawer -> **Server Diagnostics**), enter `http://<NEW_LAN_IP>:3000`, and tap **Test & Save**. No code edits or APK rebuilds are needed, and Socket.IO `/tracking` automatically reconnects to the updated URL.
- **Different Wi-Fi Network Error:** If phone and laptop are on separate networks, API calls fail with clear guidance showing the target URL and instructions to verify shared Wi-Fi and update the laptop IPv4 in Server URL.
