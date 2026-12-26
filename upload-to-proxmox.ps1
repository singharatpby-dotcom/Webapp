<#
.SYNOPSIS
    อัปโหลดแพ็กเกจ Pygame Event Quest ขึ้นเครื่อง Proxmox LXC / VM ผ่าน SCP/SSH จาก Windows

.EXAMPLE
    .\proxmox\upload-to-proxmox.ps1 -TargetHost 192.168.1.50

.EXAMPLE
    # อัปโหลดพร้อมไฟล์ .env จากเครื่องนี้ และติดตั้งอัตโนมัติทันที
    .\proxmox\upload-to-proxmox.ps1 -TargetHost 192.168.1.50 -IncludeEnv -AutoInstall
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetHost,

    [string]$User = "root",

    [int]$Port = 22,

    [string]$RemoteDir = "/root/pygame-event-quest-deploy",

    [switch]$IncludeEnv,

    [switch]$AutoInstall,

    [switch]$Rebuild
)

$ErrorActionPreference = "Stop"

$ProxmoxDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir    = Split-Path -Parent $ProxmoxDir
$Archive    = Join-Path $ProxmoxDir "pygame-event-quest-proxmox.tar.gz"
$RootEnv    = Join-Path $RootDir ".env"

if (-not (Get-Command scp -ErrorAction SilentlyContinue) -or -not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    throw "ไม่พบคำสั่ง ssh/scp บน Windows กรุณาเปิดใช้ OpenSSH Client หรือใช้ WinSCP อัปโหลดไฟล์ $Archive แทน"
}

if ($Rebuild -or -not (Test-Path $Archive)) {
    Write-Host "==> กำลังซิงก์และแพ็กไฟล์ใหม่..." -ForegroundColor Cyan
    & (Join-Path $ProxmoxDir "sync-and-pack.ps1")
}

$Target = "${User}@${TargetHost}"

Write-Host "==> [1/3] สร้างโฟลเดอร์ปลายทาง ${RemoteDir} บน ${Target}" -ForegroundColor Cyan
& ssh -p $Port $Target "mkdir -p '$RemoteDir'"
if ($LASTEXITCODE -ne 0) { throw "SSH เชื่อมต่อไม่สำเร็จ" }

Write-Host "==> [2/3] อัปโหลด pygame-event-quest-proxmox.tar.gz..." -ForegroundColor Cyan
& scp -P $Port $Archive "${Target}:${RemoteDir}/pygame-event-quest-proxmox.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "SCP อัปโหลดแพ็กเกจไม่สำเร็จ" }

if ($IncludeEnv) {
    if (-not (Test-Path $RootEnv)) {
        throw "ระบุ -IncludeEnv แต่ไม่พบไฟล์ $RootEnv"
    }
    Write-Host "==> [2.5/3] แปลง .env เป็น LF และอัปโหลดอย่างปลอดภัย..." -ForegroundColor Yellow
    $TempEnv = Join-Path ([System.IO.Path]::GetTempPath()) ("peq_" + [guid]::NewGuid().ToString("N") + ".env")
    try {
        $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        $raw = [System.IO.File]::ReadAllText($RootEnv)
        $lf = $raw -replace "`r`n", "`n" -replace "`r", "`n"
        [System.IO.File]::WriteAllText($TempEnv, $lf, $Utf8NoBom)
        & scp -P $Port $TempEnv "${Target}:${RemoteDir}/.env"
        if ($LASTEXITCODE -ne 0) { throw "SCP อัปโหลด .env ไม่สำเร็จ" }
        & ssh -p $Port $Target "chmod 600 '$RemoteDir/.env'"
    } finally {
        if (Test-Path $TempEnv) { Remove-Item -Force $TempEnv }
    }
}

Write-Host "==> [3/3] แตกไฟล์บนเครื่องปลายทาง..." -ForegroundColor Cyan
& ssh -p $Port $Target "tar -xzf '$RemoteDir/pygame-event-quest-proxmox.tar.gz' -C '$RemoteDir' && chmod +x '$RemoteDir'/scripts/*.sh"
if ($LASTEXITCODE -ne 0) { throw "แตกไฟล์บนเครื่องปลายทางไม่สำเร็จ" }

if ($AutoInstall) {
    Write-Host "==> กำลังรันสคริปต์ติดตั้ง install-lxc.sh บน ${Target}..." -ForegroundColor Green
    & ssh -t -p $Port $Target "sudo '$RemoteDir/scripts/install-lxc.sh'"
} else {
    Write-Host ""
    Write-Host "อัปโหลดและแตกไฟล์เรียบร้อยแล้ว! ขั้นตอนถัดไปบน Proxmox:" -ForegroundColor Green
    Write-Host "  ssh -p $Port $Target"
    Write-Host "  cd $RemoteDir"
    Write-Host "  # วิธีที่ 1 (แนะนำสำหรับ LXC Debian/Ubuntu): sudo ./scripts/install-lxc.sh"
    Write-Host "  # วิธีที่ 2 (สำหรับ VM/LXC ที่มี Docker)   : ./scripts/install-docker.sh"
}
