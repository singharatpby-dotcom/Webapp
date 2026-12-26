#!/usr/bin/env bash
# ==============================================================================
# install-lxc.sh
# ติดตั้ง Pygame Event Quest แบบ Native (Python venv + systemd + Nginx)
# สำหรับ Debian 11/12 หรือ Ubuntu 22.04/24.04 (Proxmox LXC หรือ VM)
#
# การใช้งาน:
#   sudo ./scripts/install-lxc.sh
#   SKIP_NGINX=1 sudo ./scripts/install-lxc.sh   # กรณีใช้ reverse proxy อื่น (เช่น NPM / Cloudflare Tunnel)
# ==============================================================================
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] กรุณารันด้วย root หรือ sudo: sudo $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_SRC="${BUNDLE_DIR}/app"
INSTALL_DIR="${INSTALL_DIR:-/opt/pygame-event-quest}"
APP_USER="${APP_USER:-pygameapp}"
SKIP_NGINX="${SKIP_NGINX:-0}"

if [[ ! -f "${APP_SRC}/main.py" ]]; then
  echo "[ERROR] ไม่พบ ${APP_SRC}/main.py — ตรวจสอบว่าแตกไฟล์แพ็กเกจครบถ้วน" >&2
  exit 1
fi

echo "==> [1/6] ติดตั้งแพ็กเกจระบบ (Python 3, venv, curl$([[ "${SKIP_NGINX}" != "1" ]] && echo ', nginx'))"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
PKGS=(python3 python3-venv python3-pip curl ca-certificates)
if [[ "${SKIP_NGINX}" != "1" ]]; then
  PKGS+=(nginx)
fi
apt-get install -y --no-install-recommends "${PKGS[@]}"

echo "==> [2/6] สร้าง user ระบบ (${APP_USER}) และโฟลเดอร์ ${INSTALL_DIR}"
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "/home/${APP_USER}" --shell /usr/sbin/nologin "${APP_USER}"
fi
mkdir -p "${INSTALL_DIR}"

# สำรอง .env เดิมไว้ถ้ามี (กรณีอัปเดตเวอร์ชันใหม่)
if [[ -f "${INSTALL_DIR}/.env" ]]; then
  cp -a "${INSTALL_DIR}/.env" "/tmp/pygame-event-quest.env.bak"
fi

echo "==> [3/6] คัดลอกไฟล์แอปไปยัง ${INSTALL_DIR}"
rm -rf "${INSTALL_DIR}/ans" "${INSTALL_DIR}/vendor"
cp -a "${APP_SRC}/." "${INSTALL_DIR}/"

# คืนค่า .env เดิม หรือสร้างใหม่จาก .env.example
if [[ -f "/tmp/pygame-event-quest.env.bak" ]]; then
  mv "/tmp/pygame-event-quest.env.bak" "${INSTALL_DIR}/.env"
  echo "    ใช้ไฟล์ .env เดิมที่มีอยู่แล้ว"
elif [[ -f "${BUNDLE_DIR}/.env" ]]; then
  cp -a "${BUNDLE_DIR}/.env" "${INSTALL_DIR}/.env"
  echo "    คัดลอก .env จากแพ็กเกจที่อัปโหลดมา"
elif [[ ! -f "${INSTALL_DIR}/.env" ]]; then
  cp "${INSTALL_DIR}/.env.example" "${INSTALL_DIR}/.env"
  GEN_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${GEN_SECRET}|" "${INSTALL_DIR}/.env"
  echo "    สร้าง ${INSTALL_DIR}/.env จาก .env.example พร้อมสุ่ม SESSION_SECRET ให้แล้ว"
  echo "    [IMPORTANT] กรุณาแก้ ${INSTALL_DIR}/.env เพื่อใส่ API_KEY และ APP_SCRIPT_URL"
fi

echo "==> [4/6] สร้าง Python virtualenv และติดตั้ง dependencies"
if [[ ! -d "${INSTALL_DIR}/.venv" ]]; then
  python3 -m venv "${INSTALL_DIR}/.venv"
fi
"${INSTALL_DIR}/.venv/bin/pip" install --upgrade pip
"${INSTALL_DIR}/.venv/bin/pip" install -r "${INSTALL_DIR}/requirements.txt"

chown -R "${APP_USER}:${APP_USER}" "${INSTALL_DIR}"
chmod 600 "${INSTALL_DIR}/.env"

echo "==> [5/6] ติดตั้ง systemd service (pygame-event-quest)"
cp "${BUNDLE_DIR}/systemd/pygame-event-quest.service" /etc/systemd/system/pygame-event-quest.service
if [[ "${SKIP_NGINX}" == "1" ]]; then
  sed -i 's|--host 127.0.0.1 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1|--host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=*|' /etc/systemd/system/pygame-event-quest.service
  echo "    ตั้งค่า Uvicorn ให้รับการเชื่อมต่อภายนอกที่ 0.0.0.0:8000 (สำหรับ NPM / Reverse Proxy ภายนอก)"
fi
systemctl daemon-reload
systemctl enable pygame-event-quest
systemctl restart pygame-event-quest

if [[ "${SKIP_NGINX}" != "1" ]]; then
  echo "==> [6/6] ตั้งค่า Nginx Reverse Proxy (พอร์ต 80 -> 127.0.0.1:8000)"
  cp "${BUNDLE_DIR}/nginx/pygame-event-quest.conf" /etc/nginx/sites-available/pygame-event-quest
  ln -sfn /etc/nginx/sites-available/pygame-event-quest /etc/nginx/sites-enabled/pygame-event-quest
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl enable nginx
  systemctl restart nginx
else
  echo "==> [6/6] ข้าม Nginx (SKIP_NGINX=1)"
fi

echo "==> ตรวจสอบสุขภาพระบบ..."
sleep 2
"${SCRIPT_DIR}/healthcheck.sh" || true

SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo ""
echo "=================================================================="
echo " ติดตั้ง Pygame Event Quest บน Proxmox เสร็จสมบูรณ์!"
echo " URL (ผ่าน Nginx): http://${SERVER_IP:-<IP-ของเครื่อง>}"
echo " URL (API Health): http://${SERVER_IP:-<IP-ของเครื่อง>}/api/health"
echo " ไฟล์ตั้งค่า     : ${INSTALL_DIR}/.env"
echo " ดู Log          : journalctl -u pygame-event-quest -f"
echo " รีสตาร์ทหลังแก้ .env: systemctl restart pygame-event-quest"
echo "=================================================================="
