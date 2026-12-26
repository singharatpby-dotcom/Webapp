#!/usr/bin/env bash
# ==============================================================================
# healthcheck.sh — ตรวจสอบสถานะ Pygame Event Quest บน Proxmox
# ==============================================================================
set -euo pipefail

APP_URL="${APP_URL:-http://127.0.0.1:8000/api/health}"

echo "--- [1] FastAPI Backend (${APP_URL}) ---"
if curl -fsS "${APP_URL}"; then
  echo ""
else
  echo "[FAIL] Backend ไม่ตอบสนองที่ ${APP_URL}" >&2
  exit 1
fi

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files | grep -q "^pygame-event-quest\.service"; then
  echo "--- [2] systemd service ---"
  systemctl is-active pygame-event-quest || true
fi

if command -v nginx >/dev/null 2>&1 && systemctl is-active --quiet nginx 2>/dev/null; then
  echo "--- [3] Nginx Proxy (http://127.0.0.1/api/health) ---"
  curl -fsS "http://127.0.0.1/api/health" && echo ""
fi
