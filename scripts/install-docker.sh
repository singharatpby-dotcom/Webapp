#!/usr/bin/env bash
# ==============================================================================
# install-docker.sh
# รัน Pygame Event Quest ด้วย Docker Compose บน Proxmox VM / LXC
#
# การใช้งาน:
#   chmod +x scripts/install-docker.sh
#   ./scripts/install-docker.sh
#   HOST_PORT=80 ./scripts/install-docker.sh   # เปลี่ยนพอร์ตฝั่ง Host เป็น 80
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${BUNDLE_DIR}"

if ! command -v docker >/dev/null 2>&1; then
  echo "[ERROR] ไม่พบคำสั่ง docker กรุณาติดตั้ง Docker Engine และ Docker Compose plugin ก่อน" >&2
  exit 1
fi

if [[ ! -f "${BUNDLE_DIR}/app/.env" ]]; then
  if [[ -f "${BUNDLE_DIR}/.env" ]]; then
    cp "${BUNDLE_DIR}/.env" "${BUNDLE_DIR}/app/.env"
    echo "==> คัดลอก .env ไปที่ app/.env"
  else
    cp "${BUNDLE_DIR}/app/.env.example" "${BUNDLE_DIR}/app/.env"
    if command -v python3 >/dev/null 2>&1; then
      GEN_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
      sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${GEN_SECRET}|" "${BUNDLE_DIR}/app/.env"
    fi
    echo "==> สร้าง app/.env จาก .env.example แล้ว"
    echo "    [IMPORTANT] กรุณาแก้ ${BUNDLE_DIR}/app/.env เพื่อใส่ API_KEY และ APP_SCRIPT_URL แล้วรัน 'docker compose up -d' ซ้ำ"
  fi
fi

chmod 600 "${BUNDLE_DIR}/app/.env" || true

echo "==> กำลัง build และสตาร์ทคอนเทนเนอร์..."
docker compose up -d --build

echo "==> รอแอปพร้อมใช้งาน..."
HOST_PORT="${HOST_PORT:-8000}"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health" >/dev/null 2>&1; then
    echo ""
    curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health"
    echo ""
    echo "==> Docker container พร้อมใช้งานที่พอร์ต ${HOST_PORT} แล้ว!"
    exit 0
  fi
  sleep 1
done

echo "[WARN] แอปยังไม่ตอบ /api/health ภายใน 20 วินาที — ดู log ด้วย: docker compose logs -f"
exit 1
