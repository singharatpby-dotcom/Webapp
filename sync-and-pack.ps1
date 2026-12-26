<#
.SYNOPSIS
    ซิงก์ไฟล์ล่าสุดของ Pygame Event Quest มาไว้ใน proxmox/app/, แปลง line endings เป็น Linux LF (UTF-8 no BOM)
    และแพ็กเป็นไฟล์ pygame-event-quest-proxmox.tar.gz พร้อมโยนขึ้น Proxmox

.EXAMPLE
    .\proxmox\sync-and-pack.ps1
#>

[CmdletBinding()]
param(
    [switch]$SkipArchive
)

$ErrorActionPreference = "Stop"

$ProxmoxDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir    = Split-Path -Parent $ProxmoxDir
$AppDir     = Join-Path $ProxmoxDir "app"
$ArchiveOut = Join-Path $ProxmoxDir "pygame-event-quest-proxmox.tar.gz"

Write-Host "==> [1/3] ซิงก์ไฟล์ runtime จากโปรเจกต์หลักไปยัง proxmox/app/" -ForegroundColor Cyan

# ล้างเฉพาะไฟล์โค้ดเดิม (เก็บ app/.env ไว้ถ้าผู้ใช้เคยสร้างไว้)
$PreserveEnv = $null
$AppEnvPath = Join-Path $AppDir ".env"
if (Test-Path $AppEnvPath) {
    $PreserveEnv = [System.IO.File]::ReadAllBytes($AppEnvPath)
}

if (Test-Path $AppDir) {
    Remove-Item -Recurse -Force $AppDir
}
New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $AppDir "ans") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $AppDir "vendor") | Out-Null

$RootFiles = @(
    "main.py",
    "Home.html",
    "Login.html",
    "Game.html",
    "pyodide-worker.js",
    "scene3d.js",
    "requirements.txt",
    ".env.example"
)

foreach ($file in $RootFiles) {
    $src = Join-Path $RootDir $file
    if (-not (Test-Path $src)) {
        throw "ไม่พบไฟล์จำเป็น: $src"
    }
    Copy-Item -Path $src -Destination (Join-Path $AppDir $file) -Force
}

# คัดลอกเฉลย ans/answer_lesson_*.py (ไม่เอา __pycache__)
Get-ChildItem -Path (Join-Path $RootDir "ans") -Filter "answer_lesson_*.py" -File | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination (Join-Path (Join-Path $AppDir "ans") $_.Name) -Force
}

# คัดลอก vendor/*.js
Get-ChildItem -Path (Join-Path $RootDir "vendor") -Filter "*.js" -File | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination (Join-Path (Join-Path $AppDir "vendor") $_.Name) -Force
}

if ($null -ne $PreserveEnv) {
    [System.IO.File]::WriteAllBytes($AppEnvPath, $PreserveEnv)
    Write-Host "    (คงไฟล์ proxmox/app/.env เดิมไว้ — จะไม่ถูกแพ็กลงใน .tar.gz)" -ForegroundColor Yellow
}

Write-Host "==> [2/3] แปลงไฟล์ข้อความทั้งหมดใน proxmox/ เป็น UTF-8 (no BOM) + Unix LF (\n)" -ForegroundColor Cyan

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$TextExtensions = @(
    ".py", ".html", ".js", ".txt", ".example", ".sh", ".conf",
    ".service", ".yml", ".yaml", ".md", ".dockerignore", ".gitignore"
)
$ExactTextNames = @("Dockerfile", ".dockerignore", ".gitignore", ".env.example")

$ConvertedCount = 0
Get-ChildItem -Path $ProxmoxDir -Recurse -File | ForEach-Object {
    $ext = $_.Extension.ToLowerInvariant()
    if ($_.Name -like "*.tar.gz" -or $_.Name -like "*.zip" -or $_.Name -eq ".env") {
        return
    }
    if ($TextExtensions -contains $ext -or $ExactTextNames -contains $_.Name) {
        $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
        # ตัด UTF-8 BOM (EF BB BF) ถ้ามี
        if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
            $bytes = $bytes[3..($bytes.Length - 1)]
        }
        $text = $Utf8NoBom.GetString($bytes)
        $normalized = $text -replace "`r`n", "`n" -replace "`r", "`n"
        [System.IO.File]::WriteAllText($_.FullName, $normalized, $Utf8NoBom)
        $ConvertedCount++
    }
}
Write-Host "    แปลงและตรวจสอบแล้ว $ConvertedCount ไฟล์ (UTF-8 no BOM, LF)" -ForegroundColor Green

if ($SkipArchive) {
    Write-Host "==> ข้ามการสร้าง .tar.gz (-SkipArchive)" -ForegroundColor Yellow
    exit 0
}

Write-Host "==> [3/3] สร้างแพ็กเกจ Linux (.tar.gz) พร้อมสิทธิ์ chmod +x บนสคริปต์ .sh" -ForegroundColor Cyan

$PythonCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $PythonCmd) {
    $PythonCmd = Get-Command python3 -ErrorAction SilentlyContinue
}
if (-not $PythonCmd) {
    throw "ไม่พบคำสั่ง python หรือ python3 สำหรับสร้างไฟล์ .tar.gz"
}

$PyScript = @'
import os
import sys
import tarfile
from pathlib import Path

proxmox_dir = Path(sys.argv[1]).resolve()
out_path = Path(sys.argv[2]).resolve()

include_items = [
    "app",
    "nginx",
    "systemd",
    "scripts",
    "Dockerfile",
    "docker-compose.yml",
    ".dockerignore",
    "README.md",
]

excluded_names = {".env", "__pycache__", ".pytest_cache", ".DS_Store", "Thumbs.db"}

def should_skip(path: Path) -> bool:
    if path.name in excluded_names:
        return True
    if path.name.startswith(".env.") and path.name != ".env.example":
        return True
    if path.suffix in {".pyc", ".pyo", ".ps1"} or path.name.endswith(".tar.gz"):
        return True
    return False

count = 0
with tarfile.open(out_path, "w:gz", format=tarfile.GNU_FORMAT) as tar:
    for rel in include_items:
        target = proxmox_dir / rel
        if not target.exists():
            continue
        if target.is_file():
            paths = [target]
        else:
            paths = sorted(p for p in target.rglob("*") if not should_skip(p))
        for p in paths:
            if any(part in excluded_names for part in p.relative_to(proxmox_dir).parts):
                continue
            arcname = p.relative_to(proxmox_dir).as_posix()
            ti = tar.gettarinfo(str(p), arcname=arcname)
            ti.uid = 0
            ti.gid = 0
            ti.uname = "root"
            ti.gname = "root"
            if p.is_dir():
                ti.mode = 0o755
                tar.addfile(ti)
            else:
                ti.mode = 0o755 if p.suffix == ".sh" else 0o644
                with p.open("rb") as f:
                    tar.addfile(ti, f)
                count += 1

print(f"PACKED_FILES={count}")
'@

$pyResult = $PyScript | & $PythonCmd.Source - $ProxmoxDir $ArchiveOut
if ($LASTEXITCODE -ne 0) {
    throw "สร้างไฟล์ .tar.gz ไม่สำเร็จ"
}

$ArchiveInfo = Get-Item $ArchiveOut
$Hash = (Get-FileHash -Path $ArchiveOut -Algorithm SHA256).Hash
$SizeKB = [math]::Round($ArchiveInfo.Length / 1KB, 1)

Write-Host ""
Write-Host "==================================================================" -ForegroundColor Green
Write-Host " เตรียมไฟล์สำหรับ Proxmox เสร็จสมบูรณ์!" -ForegroundColor Green
Write-Host " โฟลเดอร์ : $ProxmoxDir"
Write-Host " แพ็กเกจ : $ArchiveOut ($SizeKB KB)"
Write-Host " SHA256   : $Hash"
Write-Host " $pyResult"
Write-Host "==================================================================" -ForegroundColor Green
