<#
.SYNOPSIS
    Builds the standalone CabWheel Controller native Windows executable (no terminal window).

.PARAMETER CreateShortcut
    Creates a "CabWheel Controller" shortcut on the current user's Desktop.

.EXAMPLE
    .\scripts\build-windows-app.ps1
    .\scripts\build-windows-app.ps1 -CreateShortcut
#>
[CmdletBinding()]
param(
    [switch]$CreateShortcut
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DesktopDir = Join-Path $RepoRoot "desktop"
$AssetsDir = Join-Path $DesktopDir "assets"
$ServerDir = Join-Path $RepoRoot "server"
$IconSrc = Join-Path $RepoRoot "app\assets\icon-512.png"
$IconPng = Join-Path $AssetsDir "icon-512.png"
$IconIco = Join-Path $AssetsDir "ets2_wheel.ico"
$DistDir = Join-Path $DesktopDir "dist"
$WorkDir = Join-Path $DesktopDir "build"
$Entry = Join-Path $DesktopDir "main.py"

$Python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $Python) {
    throw "Python 3 is required to build ETS2WheelBridge.exe."
}

New-Item -ItemType Directory -Force -Path $AssetsDir | Out-Null
if ((Test-Path $IconSrc) -and (-not (Test-Path $IconPng))) {
    Copy-Item $IconSrc $IconPng -Force
}

if ((Test-Path $IconPng) -and (-not (Test-Path $IconIco))) {
    & $Python -c "from PIL import Image; Image.open(r'$IconPng').convert('RGBA').save(r'$IconIco', format='ICO', sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])"
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to generate ets2_wheel.ico"
    }
}

Write-Host "=== Building ETS2WheelBridge.exe (windowed, no terminal) ===" -ForegroundColor Cyan

# Clear Windows ReadOnly attribute on build/dist folders so PyInstaller --clean never hits Access Denied.
foreach ($dir in @($WorkDir, $DistDir)) {
    if (Test-Path $dir) {
        attrib -R "$dir\*" /S /D 2>$null
        attrib -R "$dir" 2>$null
    }
}

$PyiArgs = @(
    "-m", "PyInstaller",
    "--noconfirm",
    "--clean",
    "--onefile",
    "--windowed",
    "--name", "ETS2WheelBridge",
    "--icon", $IconIco,
    "--paths", $RepoRoot,
    "--paths", $ServerDir,
    "--distpath", $DistDir,
    "--workpath", $WorkDir,
    "--specpath", $DesktopDir,
    "--add-data", "$AssetsDir;assets",
    "--collect-all", "vgamepad",
    "--hidden-import", "websockets",
    "--hidden-import", "websockets.asyncio.server",
    "--hidden-import", "pynput.keyboard._win32",
    "--hidden-import", "pynput.mouse._win32",
    "--hidden-import", "pystray._win32",
    "--hidden-import", "ets2_bridge.server",
    "--hidden-import", "ets2_bridge.telemetry",
    "--hidden-import", "ets2_bridge.gamepad",
    "--hidden-import", "ets2_bridge.keyboard",
    "--hidden-import", "ets2_bridge.hotkeys",
    "--hidden-import", "ets2_bridge.network",
    "--hidden-import", "ets2_bridge.protocol",
    "--hidden-import", "ets2_bridge.config",
    $Entry
)

& $Python @PyiArgs
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller build failed with exit code $LASTEXITCODE"
}

$ExePath = Join-Path $DistDir "ETS2WheelBridge.exe"
$ExeInfo = Get-Item $ExePath
$SizeMb = [math]::Round($ExeInfo.Length / 1MB, 2)
Write-Host ""
Write-Host "SUCCESS: $ExePath ($SizeMb MB)" -ForegroundColor Green

if ($CreateShortcut) {
    $DesktopFolder = [Environment]::GetFolderPath("Desktop")
    $ShortcutPath = Join-Path $DesktopFolder "CabWheel Controller.lnk"
    $WshShell = New-Object -ComObject WScript.Shell
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $ExePath
    $Shortcut.WorkingDirectory = $DistDir
    $Shortcut.IconLocation = "$ExePath,0"
    $Shortcut.Description = "CabWheel Controller — Native Windows Bridge"
    $Shortcut.Save()
    Write-Host "Created Desktop shortcut: $ShortcutPath" -ForegroundColor Green
}
