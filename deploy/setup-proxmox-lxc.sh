#!/usr/bin/env bash
# ==============================================================================
# setup-proxmox-lxc.sh — สคริปต์ติดตั้ง Pygame Event Quest บน Proxmox LXC / VM
# รองรับ Ubuntu 22.04/24.04 และ Debian 12
# วิธีใช้: sudo bash deploy/setup-proxmox-lxc.sh
# ==============================================================================
set -euo pipefail

APP_DIR="/opt/pygame-event-quest"
APP_USER="peq"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "กรุณารันด้วยสิทธิ์ root: sudo bash deploy/setup-proxmox-lxc.sh" >&2
  exit 1
fi

echo "[1/6] ติดตั้งแพ็กเกจระบบ (python3, venv, pip, curl)..."
apt-get update -y
apt-get install -y python3 python3-venv python3-pip curl

echo "[2/6] สร้างผู้ใช้ระบบแบบ non-root (${APP_USER})..."
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin "${APP_USER}"
fi

echo "[3/6] คัดลอกไฟล์แอปไปยัง ${APP_DIR}..."
mkdir -p "${APP_DIR}"
for item in main.py Home.html Login.html Game.html pyodide-worker.js scene3d.js requirements.txt .env.example ans vendor tests; do
  if [[ -e "${SRC_DIR}/${item}" ]]; then
    rm -rf "${APP_DIR:?}/${item}"
    cp -r "${SRC_DIR}/${item}" "${APP_DIR}/${item}"
  fi
done

echo "[4/6] สร้าง Python virtualenv และติดตั้ง dependencies..."
python3 -m venv "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/pip" install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${APP_DIR}/requirements.txt"

echo "[5/6] เตรียมไฟล์ .env (ถ้ายังไม่มี)..."
if [[ ! -f "${APP_DIR}/.env" ]]; then
  cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  SECRET="$("${APP_DIR}/.venv/bin/python" -c 'import secrets; print(secrets.token_urlsafe(48))')"
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${SECRET}|" "${APP_DIR}/.env"
  echo "  -> สร้าง ${APP_DIR}/.env พร้อมสุ่ม SESSION_SECRET ให้แล้ว"
  echo "  -> อย่าลืมแก้ API_KEY และ APP_SCRIPT_URL ใน ${APP_DIR}/.env"
fi

chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"
chmod 600 "${APP_DIR}/.env"

echo "[6/6] ติดตั้งและเปิดทำงาน systemd service..."
cp "${SCRIPT_DIR}/pygame-event-quest.service" /etc/systemd/system/pygame-event-quest.service
systemctl daemon-reload
systemctl enable --now pygame-event-quest.service

sleep 2
echo ""
echo "================================================================="
echo "ติดตั้งเสร็จสิ้น! กำลังทดสอบ /api/health ..."
curl -fsS http://127.0.0.1:8000/api/health || true
echo ""
echo "-----------------------------------------------------------------"
IP_ADDR="$(hostname -I | awk '{print $1}')"
echo "เข้าใช้งานได้ที่: http://${IP_ADDR:-<SERVER_IP>}:8000/Home.html"
echo "แก้ไข config:   sudo nano ${APP_DIR}/.env"
echo "รีสตาร์ทแอป:    sudo systemctl restart pygame-event-quest"
echo "ดู log สด:      sudo journalctl -u pygame-event-quest -f"
echo "================================================================="
