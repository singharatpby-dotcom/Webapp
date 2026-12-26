# คู่มือโยนขึ้น Proxmox VE (`proxmox-deploy`)

โฟลเดอร์นี้คัดเฉพาะไฟล์ที่จำเป็นสำหรับการนำ **Pygame Event Quest (เวอร์ชัน 3D)** ขึ้นรันทดสอบและใช้งานจริงบนเซิร์ฟเวอร์ **Proxmox VE** โดยไม่มีไฟล์ขยะหรือความลับ `.env` ติดไปด้วย

---

## สเปก Proxmox ที่แนะนำ (เบาและพอสำหรับ 1 ห้องเรียน)
* **ประเภท:** **LXC Container** (Ubuntu 24.04 / Debian 12) หรือ **Linux VM**
* **CPU:** 1–2 vCPU
* **RAM:** 512 MB – 1 GB *(แนะนำ 1 GB เผื่อ pip install)*
* **Disk:** 4–8 GB

---

## ขั้นที่ 1: โยนโฟลเดอร์ `proxmox-deploy` ขึ้นเครื่อง Proxmox (LXC/VM)

จากเครื่อง Windows (PowerShell) ใช้คำสั่ง `scp` *(เปลี่ยน `user@IP_PROXMOX_VM` เป็น IP ของ LXC/VM ที่สร้างไว้)*:

```powershell
scp -r "D:\test\proxmox-deploy" user@<IP_VM_OR_LXC>:~/proxmox-deploy
```

*(หรือใช้ WinSCP / FileZilla ลากโฟลเดอร์นี้ไปวางบนเซิร์ฟเวอร์ก็ได้)*

---

## ขั้นที่ 2: เลือกวิธีรันบน Proxmox (เลือก 1 วิธี)

### วิธี A: รันบน Ubuntu/Debian LXC ด้วย `systemd` *(แนะนำสุดบน Proxmox — เบา เร็ว ใช้ RAM น้อย)*

SSH เข้า LXC/VM แล้วรันสคริปต์ติดตั้งอัตโนมัติ:

```bash
cd ~/proxmox-deploy
sudo bash deploy/setup-proxmox-lxc.sh
```

จากนั้นกรอกค่า `API_KEY` และ `APP_SCRIPT_URL` ในไฟล์ `.env` แล้วรีสตาร์ท:

```bash
sudo nano /opt/pygame-event-quest/.env
sudo systemctl restart pygame-event-quest
```

คำสั่งดูแลระบบที่ใช้บ่อย:
```bash
sudo systemctl status pygame-event-quest        # เช็กสถานะ
sudo journalctl -u pygame-event-quest -f        # ดู log สด
```

---

### วิธี B: รันด้วย Docker Compose *(เหมาะกับ Proxmox VM ที่มี Docker อยู่แล้ว)*

```bash
cd ~/proxmox-deploy
cp .env.example .env

# สร้าง SESSION_SECRET แบบสุ่ม แล้วแก้ API_KEY / APP_SCRIPT_URL ใน .env
python3 -c "import secrets; print('SESSION_SECRET=' + secrets.token_urlsafe(48))"
nano .env

# สร้างอิมเมจและเปิดรันเบื้องหลัง
docker compose up -d --build
```

ดูสถานะและ log:
```bash
docker compose ps
docker compose logs -f
```

---

## ขั้นที่ 3: ทดสอบหลังเปิดเซิร์ฟเวอร์

1. เช็ก health บนเซิร์ฟเวอร์:
   ```bash
   curl -s http://127.0.0.1:8000/api/health
   ```
   ตรวจดูว่า `"ready": true`, `"ai_configured": true`, `"storage_configured": true`
2. เปิดเบราว์เซอร์จากเครื่องอื่นในวง LAN ไปที่:
   * `http://<IP_VM_OR_LXC>:8000/Home.html` (หน้าหลัก + 3D Event Stage)
   * `http://<IP_VM_OR_LXC>:8000/Login.html` (หน้าเข้าสู่ระบบ + 3D Gyroscope)
   * `http://<IP_VM_OR_LXC>:8000/Game.html` (ห้องแล็บ Pyodide + 3D Mission Reactor)
3. รันชุดทดสอบยืนยัน (ถ้าต้องการ):
   ```bash
   /opt/pygame-event-quest/.venv/bin/pytest /opt/pygame-event-quest/tests -q
   ```

---

## ขั้นที่ 4 (ตัวเลือก): เปิดพอร์ต 80 / HTTPS ด้วย Nginx หรือ Cloudflare Tunnel

* **Nginx Reverse Proxy:** มีไฟล์ตัวอย่างที่ `deploy/nginx-peq.conf` (ตั้ง `proxy_read_timeout 150s` ไว้รองรับ AI ที่ตอบช้าแล้ว)
  ```bash
  sudo apt install -y nginx
  sudo cp deploy/nginx-peq.conf /etc/nginx/sites-available/pygame-event-quest
  sudo ln -sf /etc/nginx/sites-available/pygame-event-quest /etc/nginx/sites-enabled/pygame-event-quest
  sudo rm -f /etc/nginx/sites-enabled/default
  sudo nginx -t && sudo systemctl reload nginx
  ```
* **Cloudflare Tunnel (ฟรี ได้ HTTPS ทันทีไม่ต้องเปิดพอร์ตเราเตอร์):** ชี้ Tunnel มาที่ `http://127.0.0.1:8000` แล้วแก้ `ALLOWED_ORIGINS` ใน `.env` เป็นโดเมน `https://...` ของคุณ

---

## ข้อควรระวังเรื่องความปลอดภัย
* ไฟล์ `.env` ถูกตั้งสิทธิ์ `chmod 600` และไม่ถูกแพ็กเข้าไปใน Docker image (`.dockerignore` กันไว้แล้ว)
* ทั้ง Docker และ `systemd` รันแอปด้วยผู้ใช้ **non-root** (`appuser` / `peq`)
* หากใช้งานจริงผ่านโดเมน ให้แก้ `ALLOWED_ORIGINS=https://your-domain.com` ใน `.env`

---

## การอัปเดตโค้ดขึ้น Proxmox ที่ติดตั้งไว้แล้ว (ไม่ทับ `.env`)
1. โยนโฟลเดอร์ `proxmox-deploy` เวอร์ชันล่าสุดทับบนเครื่อง Proxmox:
   ```powershell
   scp -r "D:\test\proxmox-deploy" user@<IP_VM_OR_LXC>:~/proxmox-deploy
   ```
2. รันคำสั่งอัปเดตบน Proxmox:
   * **กรณีรันด้วย `systemd` (LXC/VM):**
     ```bash
     cd ~/proxmox-deploy
     sudo bash deploy/setup-proxmox-lxc.sh
     ```
     *(สคริปต์จะคัดลอกไฟล์โค้ดใหม่โดย **ไม่เขียนทับ** `/opt/pygame-event-quest/.env` เดิม และรีสตาร์ท service ให้อัตโนมัติ)*
   * **กรณีรันด้วย Docker Compose:**
     ```bash
     cd ~/proxmox-deploy
     docker compose up -d --build
     ```
3. หากมีการอัปเดต `apps_script.gs` (เช่น ระบบตั้งชื่อเล่น/เปลี่ยนรหัสผ่าน) อย่าลืม **Deploy → Manage deployments → Edit → New version → Deploy** ใน Google Apps Script ด้วย

