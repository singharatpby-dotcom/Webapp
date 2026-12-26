# คู่มือ Deploy 「Pygame Event Quest」 ขึ้น Proxmox VE

โฟลเดอร์นี้ถูกเตรียมและแปลงไฟล์ให้พร้อมใช้งานบน **Linux / Proxmox VE** เรียบร้อยแล้ว:

- คัดแยกเฉพาะไฟล์ที่ต้องใช้ตอนรันจริงไว้ใน `app/` (ไม่รวม `tests/`, `video/`, `agent-handoff/`, `__pycache__/`, และไม่ติดไฟล์ความลับ `.env` ลงในแพ็กเกจ)
- แปลงไฟล์ข้อความทั้งหมดเป็น **UTF-8 (ไม่มี BOM) + Unix LF (`\n`)** เพื่อให้รันบน Linux ได้ไม่ติด `\r`
- แพ็กเป็นไฟล์ **`pygame-event-quest-proxmox.tar.gz`** พร้อมสิทธิ์ execute (`chmod +x`) บนสคริปต์ `.sh` ทุกตัว
- รองรับทั้ง **Proxmox LXC (Python venv + systemd + Nginx)** และ **Docker Compose**

---

## โครงสร้างไฟล์ใน `proxmox/`

```text
proxmox/
├── app/                                # โค้ด runtime พร้อมรัน (main.py, HTML, JS, vendor/, ans/, requirements.txt, .env.example)
├── nginx/pygame-event-quest.conf       # Nginx Reverse Proxy (พอร์ต 80 -> 8000, timeout 180s รองรับ AI)
├── systemd/pygame-event-quest.service  # Systemd service (รันอัตโนมัติตอนบูต, --workers 1)
├── Dockerfile                          # Production Docker image (Python 3.12-slim, non-root, healthcheck)
├── docker-compose.yml                  # รันด้วย Docker Compose
├── scripts/
│   ├── create-lxc-on-pve.sh            # (เลือกใช้) สร้าง Debian 12 LXC บน Proxmox VE Host อัตโนมัติ
│   ├── install-lxc.sh                  # ติดตั้งแบบ Native ใน LXC/VM (Python + systemd + Nginx)
│   ├── install-docker.sh               # ติดตั้งแบบ Docker Compose
│   └── healthcheck.sh                  # ตรวจสุขภาพระบบ (/api/health, systemd, nginx)
├── sync-and-pack.ps1                   # รันบน Windows เมื่อแก้โค้ด เพื่อซิงก์+แปลง LF+แพ็ก .tar.gz ใหม่
├── upload-to-proxmox.ps1               # รันบน Windows เพื่อโยนขึ้น Proxmox ผ่าน SCP/SSH ในคำสั่งเดียว
└── pygame-event-quest-proxmox.tar.gz   # แพ็กเกจพร้อมอัปโหลดขึ้น Proxmox ทันที
```

---

## วิธีที่ 1: โยนขึ้น Proxmox LXC / VM ที่สร้างไว้แล้ว (แนะนำ — เร็วที่สุด)

### 1.1 อัปโหลดจากเครื่อง Windows (เลือก 1 วิธี)

**แบบ A — ใช้สคริปต์ PowerShell (คำสั่งเดียวจบ):**

```powershell
# โยนเฉพาะแพ็กเกจ (ไปแก้ .env เองบน Proxmox)
.\proxmox\upload-to-proxmox.ps1 -TargetHost <IP-ของ-LXC-หรือ-VM>

# หรือโยนพร้อมไฟล์ .env จากเครื่องนี้ และติดตั้งอัตโนมัติทันที
.\proxmox\upload-to-proxmox.ps1 -TargetHost <IP-ของ-LXC-หรือ-VM> -IncludeEnv -AutoInstall
```

**แบบ B — ใช้ WinSCP / FileZilla / `scp`:**

อัปโหลดไฟล์ `proxmox/pygame-event-quest-proxmox.tar.gz` ไปที่ `/root/` ของเครื่อง LXC/VM แล้ว SSH เข้าไปรัน:

```bash
mkdir -p /root/pygame-event-quest-deploy
tar -xzf /root/pygame-event-quest-proxmox.tar.gz -C /root/pygame-event-quest-deploy
cd /root/pygame-event-quest-deploy
sudo ./scripts/install-lxc.sh
```

> ถ้าใช้ **Nginx Proxy Manager (NPM)** หรือ **Cloudflare Tunnel** จาก LXC/เครื่องอื่นอยู่แล้วและไม่ต้องการ Nginx ในเครื่อง:
> ```bash
> SKIP_NGINX=1 sudo ./scripts/install-lxc.sh
> ```
> สคริปต์จะตั้งค่า Uvicorn ให้ฟังที่ `0.0.0.0:8000` อัตโนมัติ สามารถชี้ Reverse Proxy มาที่ `http://<IP-ของ-LXC>:8000` ได้ทันที

### 1.2 ตั้งค่า `.env` บนเครื่อง Proxmox

ถ้าไม่ได้ส่ง `.env` มาด้วย ให้แก้ไขไฟล์:

```bash
sudo nano /opt/pygame-event-quest/.env
```

ค่าที่จำเป็นต้องตรวจ/กรอก:
- `API_KEY` — คีย์ผู้ให้บริการ AI
- `AI_BASE_URL` และ `AI_MODEL` — เช่น `https://api.maxplus-ai.cc/v1` / `deepseek-v4-flash-0731`
- `APP_SCRIPT_URL` — URL ของ Google Apps Script Web App (`/exec`)
- `SESSION_SECRET` — สคริปต์ `install-lxc.sh` สุ่มให้แล้วอัตโนมัติ (ห้ามลบทิ้ง มิฉะนั้น session นักเรียนจะหลุดตอนรีสตาร์ท)
- `ALLOWED_ORIGINS` — ใส่ URL จริงของ Proxmox เช่น `http://192.168.1.50` หรือ `https://pygame.school.ac.th` (หรือ `*` สำหรับใช้งานในห้องเรียน)

หลังแก้ `.env` ให้รีสตาร์ท service และตรวจสถานะ:

```bash
sudo systemctl restart pygame-event-quest
/root/pygame-event-quest-deploy/scripts/healthcheck.sh
```

เปิดเบราว์เซอร์ที่ `http://<IP-ของ-LXC>` ได้เลย!

---

## วิธีที่ 2: สร้าง LXC ใหม่จากหน้า Shell ของ Proxmox Host (`pve`)

ถ้ายังไม่มี LXC Container สามารถส่งไฟล์ `proxmox/scripts/create-lxc-on-pve.sh` และ `proxmox/pygame-event-quest-proxmox.tar.gz` ขึ้น Proxmox Host (`pve`) แล้วรัน:

```bash
chmod +x create-lxc-on-pve.sh

# สร้าง Debian 12 LXC (ปรับ CTID, STORAGE, IP, GATEWAY ได้ตามต้องการ)
CTID=210 HOSTNAME=pygame-quest STORAGE=local-lvm IP=dhcp ./create-lxc-on-pve.sh

# ส่งแพ็กเกจเข้า CT โดยไม่ต้องเปิด SSH
pct push 210 pygame-event-quest-proxmox.tar.gz /root/pygame-event-quest-proxmox.tar.gz

# แตกไฟล์และติดตั้งใน CT
pct exec 210 -- bash -lc 'mkdir -p /root/deploy && tar -xzf /root/pygame-event-quest-proxmox.tar.gz -C /root/deploy && /root/deploy/scripts/install-lxc.sh'
```

**สเปก LXC ที่แนะนำสำหรับห้องเรียน (25–50 คนพร้อมกัน):**
- **OS:** Debian 12 หรือ Ubuntu 24.04 (Unprivileged)
- **CPU:** 2 vCPU
- **RAM:** 1 GB (1024 MB) + Swap 512 MB
- **Disk:** 8 GB

---

## วิธีที่ 3: รันด้วย Docker Compose บน Proxmox VM / Docker LXC

หลังอัปโหลดและแตกไฟล์ `pygame-event-quest-proxmox.tar.gz`:

```bash
cd /root/pygame-event-quest-deploy
./scripts/install-docker.sh
```

- แก้ค่าใน `app/.env` แล้วรัน `docker compose up -d` เพื่อโหลดค่าใหม่
- ต้องการเปลี่ยนพอร์ตฝั่ง Host เป็นพอร์ต 80: `HOST_PORT=80 ./scripts/install-docker.sh`
- ดู log: `docker compose logs -f`

---

## ข้อสำคัญด้านสถาปัตยกรรมบน Proxmox

1. **ต้องรัน Uvicorn ด้วย `--workers 1` เสมอ** (ตั้งค่าไว้แล้วทั้งใน `systemd` และ `Dockerfile`)
   เพราะระบบ Rate Limiting, `_STUDENT_LOCKS` (กันคะแนนหายเมื่อนักเรียนกดส่งพร้อมกัน) และ Google Sheet Cache ทำงานอยู่ในหน่วยความจำของโปรเซสเดียว และ FastAPI เป็น async (`httpx.AsyncClient`) รองรับนักเรียนทั้งห้องได้สบายด้วย 1 worker
2. **ตั้งค่า Nginx `proxy_read_timeout 180s;`** (ตั้งไว้ให้แล้วใน `nginx/pygame-event-quest.conf`)
   เพื่อป้องกัน `504 Gateway Timeout` เวลารอ AI (reasoning model) ตรวจโค้ดหรือตอบแชท
3. **การอัปเดตโค้ดในอนาคต**
   เมื่อแก้ไฟล์ในโฟลเดอร์หลัก (`main.py`, `Home.html`, `Game.html` ฯลฯ) ให้รันบน Windows:
   ```powershell
   .\proxmox\sync-and-pack.ps1
   .\proxmox\upload-to-proxmox.ps1 -TargetHost <IP> -AutoInstall
   ```
   สคริปต์ `install-lxc.sh` จะ **สำรองและคงไฟล์ `/opt/pygame-event-quest/.env` เดิมไว้ให้อัตโนมัติ**

---

## คำสั่งตรวจสอบและแก้ปัญหาบน Proxmox

```bash
# ดูสถานะ service
sudo systemctl status pygame-event-quest

# ดู log แบบ real-time (JSON lines)
sudo journalctl -u pygame-event-quest -f

# เช็ก API health
curl -s http://127.0.0.1/api/health | python3 -m json.tool

# ดู log Nginx
sudo tail -n 50 /var/log/nginx/pygame-event-quest.error.log
```
