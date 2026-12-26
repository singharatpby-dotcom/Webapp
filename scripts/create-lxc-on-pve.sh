#!/usr/bin/env bash
# ==============================================================================
# create-lxc-on-pve.sh
# รันบน Proxmox VE Host (pve) เพื่อสร้าง LXC Container สำหรับ Pygame Event Quest
#
# ตัวอย่างการใช้งาน:
#   chmod +x create-lxc-on-pve.sh
#   CTID=210 HOSTNAME=pygame-quest STORAGE=local-lvm ./create-lxc-on-pve.sh
#
# หรือกำหนด IP แบบ Static:
#   CTID=210 IP=192.168.1.50/24 GATEWAY=192.168.1.1 ./create-lxc-on-pve.sh
# ==============================================================================
set -euo pipefail

if ! command -v pct >/dev/null 2>&1; then
  echo "[ERROR] ไม่พบคำสั่ง pct — สคริปต์นี้ต้องรันบน Proxmox VE Host (ไม่ใช่ใน VM/LXC)" >&2
  exit 1
fi

CTID="${CTID:-210}"
HOSTNAME="${HOSTNAME:-pygame-event-quest}"
CORES="${CORES:-2}"
MEMORY="${MEMORY:-1024}"       # MB (เพียงพอสำหรับ FastAPI + Nginx)
SWAP="${SWAP:-512}"            # MB
DISK="${DISK:-8}"              # GB
STORAGE="${STORAGE:-local-lvm}"
TEMPLATE_STORAGE="${TEMPLATE_STORAGE:-local}"
BRIDGE="${BRIDGE:-vmbr0}"
IP="${IP:-dhcp}"               # dhcp หรือ 192.168.x.x/24
GATEWAY="${GATEWAY:-}"         # จำเป็นเมื่อตั้ง IP แบบ static
UNPRIVILEGED="${UNPRIVILEGED:-1}"
FEATURES="${FEATURES:-nesting=1}"

if pct status "${CTID}" >/dev/null 2>&1; then
  echo "[ERROR] CTID ${CTID} มีอยู่แล้ว กรุณากำหนด CTID ใหม่ เช่น CTID=211 ./create-lxc-on-pve.sh" >&2
  exit 1
fi

echo "==> อัปเดตรายการ template บน Proxmox..."
pveam update

TEMPLATE="$(pveam available --section system | awk '/debian-12-standard_.*_amd64\.tar\.zst/{print $2}' | sort -V | tail -n 1)"
if [[ -z "${TEMPLATE}" ]]; then
  echo "[ERROR] ไม่พบ Debian 12 template ใน pveam available" >&2
  exit 1
fi

if ! pveam list "${TEMPLATE_STORAGE}" | grep -q "${TEMPLATE}"; then
  echo "==> ดาวน์โหลด template: ${TEMPLATE}"
  pveam download "${TEMPLATE_STORAGE}" "${TEMPLATE}"
fi

NET0="name=eth0,bridge=${BRIDGE},ip=${IP}"
if [[ "${IP}" != "dhcp" && -n "${GATEWAY}" ]]; then
  NET0="${NET0},gw=${GATEWAY}"
fi

echo "==> กำลังสร้าง LXC CTID=${CTID} (${HOSTNAME})..."
pct create "${CTID}" "${TEMPLATE_STORAGE}:vztmpl/${TEMPLATE}" \
  --hostname "${HOSTNAME}" \
  --cores "${CORES}" \
  --memory "${MEMORY}" \
  --swap "${SWAP}" \
  --rootfs "${STORAGE}:${DISK}" \
  --net0 "${NET0}" \
  --unprivileged "${UNPRIVILEGED}" \
  --features "${FEATURES}" \
  --onboot 1 \
  --start 1

echo "==> รอให้ container พร้อมทำงาน..."
sleep 5

echo "==> ติดตั้งแพ็กเกจพื้นฐานใน CT ${CTID} (openssh-server, curl, sudo, ca-certificates)..."
pct exec "${CTID}" -- bash -lc "apt-get update && apt-get install -y openssh-server curl sudo ca-certificates"

CT_IP="$(pct exec "${CTID}" -- hostname -I | awk '{print $1}')"

echo ""
echo "=================================================================="
echo " สร้าง LXC Container สำเร็จ!"
echo " CTID      : ${CTID}"
echo " Hostname  : ${HOSTNAME}"
echo " IP        : ${CT_IP:-รอตรวจสอบด้วย pct exec ${CTID} -- ip a}"
echo "=================================================================="
echo ""
echo "ขั้นตอนถัดไป:"
echo "1) ตั้งรหัสผ่าน root ใน CT (สำหรับเข้า SSH/SCP):"
echo "   pct exec ${CTID} -- passwd"
echo "   (หรือส่งไฟล์ตรงจาก Proxmox Host เข้า CT ด้วย pct push):"
echo "   pct push ${CTID} pygame-event-quest-proxmox.tar.gz /root/pygame-event-quest-proxmox.tar.gz"
echo ""
echo "2) แตกไฟล์และติดตั้งภายใน CT:"
echo "   pct exec ${CTID} -- bash -lc 'mkdir -p /root/deploy && tar -xzf /root/pygame-event-quest-proxmox.tar.gz -C /root/deploy && /root/deploy/scripts/install-lxc.sh'"
