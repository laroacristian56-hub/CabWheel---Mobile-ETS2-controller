<#
.SYNOPSIS
    Starts the CabWheel Controller over an offline USB cable using ADB reverse.

.DESCRIPTION
    Locates adb (on PATH or C:\Android\platform-tools\adb.exe), verifies an
    Android device is connected and authorized, sets up ADB reverse port
    forwarding (tcp:<Port> -> tcp:<Port>), verifies the forwarding table, and
    launches server\server.py in --usb mode.

    Requires NO router, NO Wi-Fi, NO mobile data, and NO USB tethering.
    In the Android app, enter IP: 127.0.0.1

.PARAMETER Port
    TCP port to forward and listen on. Defaults to 8765.

.PARAMETER Serial
    Optional Android device serial number when multiple devices are connected.

.PARAMETER DryRun
    Pass --dry-run to server\server.py (test without ViGEmBus driver).

.PARAMETER AllowDryRun
    Pass --allow-dry-run to server\server.py.

.PARAMETER WatchdogMs
    Optional failsafe watchdog timeout in milliseconds (0 disables watchdog; server default is 500).

.PARAMETER VerboseLog
    Pass --verbose to server\server.py.

.EXAMPLE
    .\scripts\start-usb.ps1

.EXAMPLE
    .\scripts\start-usb.ps1 -Port 8765 -DryRun
#>

[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8765,

    [string]$Serial = '',

    [switch]$DryRun,

    [switch]$AllowDryRun,

    [ValidateRange(0, 60000)]
    [int]$WatchdogMs = 0,

    [switch]$VerboseLog
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ServerScript = Join-Path $RepoRoot 'server\server.py'

function Resolve-AdbPath {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }

    $candidates = @(
        'C:\Android\platform-tools\adb.exe'
    )

    if ($env:ANDROID_HOME) {
        $candidates += (Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe')
    }
    if ($env:ANDROID_SDK_ROOT) {
        $candidates += (Join-Path $env:ANDROID_SDK_ROOT 'platform-tools\adb.exe')
    }
    if ($env:LOCALAPPDATA) {
        $candidates += (Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe')
    }

    foreach ($path in $candidates) {
        if ($path -and (Test-Path $path)) {
            return $path
        }
    }

    return $null
}

function Resolve-PythonCommand {
    $pythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pythonCmd) {
        try {
            $verOutput = & $pythonCmd.Source --version 2>&1
            if ($LASTEXITCODE -eq 0 -and ($verOutput -match 'Python\s+3\.')) {
                return @{
                    Executable = $pythonCmd.Source
                    PrefixArgs = @()
                    Version    = ($verOutput | Select-Object -First 1).ToString().Trim()
                }
            }
        }
        catch {
            # Fall through to check 'py' launcher.
        }
    }

    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        try {
            $verOutput = & $pyLauncher.Source -3 --version 2>&1
            if ($LASTEXITCODE -eq 0 -and ($verOutput -match 'Python\s+3\.')) {
                return @{
                    Executable = $pyLauncher.Source
                    PrefixArgs = @('-3')
                    Version    = ($verOutput | Select-Object -First 1).ToString().Trim()
                }
            }
        }
        catch {
            # Handled below.
        }
    }

    return $null
}

Write-Host '=== CabWheel Controller (Offline USB / ADB Reverse) ===' -ForegroundColor Cyan

# 1. Check server script and Python
if (-not (Test-Path $ServerScript)) {
    Write-Host "[ERROR] Server script not found: $ServerScript" -ForegroundColor Red
    exit 1
}

$Python = Resolve-PythonCommand
if (-not $Python) {
    Write-Host '[ERROR] Python 3 was not found on your PATH.' -ForegroundColor Red
    Write-Host '        Install Python 3.10+ (check "Add Python to PATH") and re-run.' -ForegroundColor Yellow
    exit 1
}

# 2. Locate adb
$AdbExe = Resolve-AdbPath
if (-not $AdbExe) {
    Write-Host '[ERROR] adb.exe was not found on PATH or at C:\Android\platform-tools\adb.exe.' -ForegroundColor Red
    Write-Host ''
    Write-Host 'How to fix:' -ForegroundColor Yellow
    Write-Host '  1. Install Android SDK Platform-Tools (e.g., to C:\Android\platform-tools).'
    Write-Host '  2. Or add your platform-tools folder to the Windows PATH environment variable.'
    exit 1
}
Write-Host "ADB      : $AdbExe"

# 3. Check connected devices
$deviceLines = @(& $AdbExe devices 2>&1)
if ($LASTEXITCODE -ne 0) {
    Write-Host '[ERROR] Failed to run "adb devices":' -ForegroundColor Red
    $deviceLines | ForEach-Object { Write-Host "        $_" -ForegroundColor Red }
    exit 1
}

$devices = @()
foreach ($line in $deviceLines) {
    $trimmed = $line.ToString().Trim()
    if (-not $trimmed) { continue }
    if ($trimmed -match '^List of devices attached') { continue }
    if ($trimmed -match '^\*') { continue }

    $parts = $trimmed -split '\s+'
    if ($parts.Count -ge 2) {
        $devices += [PSCustomObject]@{
            Serial = $parts[0]
            State  = $parts[1]
        }
    }
}

if ($devices.Count -eq 0) {
    Write-Host ''
    Write-Host '[ERROR] No Android device detected over USB.' -ForegroundColor Red
    Write-Host ''
    Write-Host 'Checklist:' -ForegroundColor Yellow
    Write-Host '  1. Enable Developer Options on your phone:'
    Write-Host '     Settings -> About phone -> tap "Build number" 7 times.'
    Write-Host '  2. Enable USB Debugging:'
    Write-Host '     Settings -> System -> Developer options -> USB debugging (ON).'
    Write-Host '  3. Connect your phone using a DATA-capable USB cable (not charge-only).'
    Write-Host '  4. Unlock your phone and tap "Allow" on the USB debugging prompt.'
    Write-Host '  5. Re-run this script: .\scripts\start-usb.ps1'
    exit 1
}

$targetDevice = $null
if ($Serial) {
    $targetDevice = $devices | Where-Object { $_.Serial -eq $Serial } | Select-Object -First 1
    if (-not $targetDevice) {
        Write-Host "[ERROR] Device with serial '$Serial' was not found." -ForegroundColor Red
        Write-Host 'Connected devices:' -ForegroundColor Yellow
        $devices | ForEach-Object { Write-Host "  - $($_.Serial) ($($_.State))" }
        exit 1
    }
}
else {
    $readyDevices = @($devices | Where-Object { $_.State -eq 'device' })
    if ($readyDevices.Count -eq 1) {
        $targetDevice = $readyDevices[0]
    }
    elseif ($readyDevices.Count -gt 1) {
        Write-Host '[ERROR] Multiple authorized Android devices are connected.' -ForegroundColor Red
        Write-Host 'Re-run with -Serial <device_id>:' -ForegroundColor Yellow
        $readyDevices | ForEach-Object { Write-Host "  - $($_.Serial)" }
        exit 1
    }
    else {
        $first = $devices[0]
        Write-Host ''
        Write-Host "[ERROR] Android device '$($first.Serial)' is in state: $($first.State)" -ForegroundColor Red
        if ($first.State -eq 'unauthorized') {
            Write-Host '  Unlock your phone and accept the "Allow USB debugging?" prompt.' -ForegroundColor Yellow
            Write-Host '  (Check "Always allow from this computer" for convenience.)' -ForegroundColor Yellow
        }
        elseif ($first.State -eq 'offline') {
            Write-Host '  Unplug and replug the USB cable, or toggle USB Debugging off/on.' -ForegroundColor Yellow
        }
        exit 1
    }
}

if ($targetDevice.State -ne 'device') {
    Write-Host "[ERROR] Device '$($targetDevice.Serial)' is not ready (state: $($targetDevice.State))." -ForegroundColor Red
    if ($targetDevice.State -eq 'unauthorized') {
        Write-Host '        Unlock your phone and accept the "Allow USB debugging?" prompt.' -ForegroundColor Yellow
    }
    exit 1
}

Write-Host "Device   : $($targetDevice.Serial) (ready)" -ForegroundColor Green

$adbTargetArgs = @('-s', $targetDevice.Serial)

# 4. Set up ADB reverse port forwarding
Write-Host "Setting up ADB reverse tunnel: tcp:$Port -> tcp:$Port ..."
$revOutput = & $AdbExe @adbTargetArgs reverse "tcp:$Port" "tcp:$Port" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host '[ERROR] adb reverse failed:' -ForegroundColor Red
    $revOutput | ForEach-Object { Write-Host "        $_" -ForegroundColor Red }
    exit 1
}

# 5. Verify with adb reverse --list
$revList = @(& $AdbExe @adbTargetArgs reverse --list 2>&1)
if ($LASTEXITCODE -ne 0) {
    Write-Host '[ERROR] Failed to verify reverse forwarding with "adb reverse --list".' -ForegroundColor Red
    $revList | ForEach-Object { Write-Host "        $_" -ForegroundColor Red }
    exit 1
}

$expectedRule = "tcp:$Port"
$matchedLine = $revList | Where-Object { $_ -match [regex]::Escape($expectedRule) } | Select-Object -First 1
if (-not $matchedLine) {
    Write-Host "[ERROR] Reverse rule for $expectedRule did not appear in 'adb reverse --list'." -ForegroundColor Red
    $revList | ForEach-Object { Write-Host "        $_" -ForegroundColor Yellow }
    exit 1
}

Write-Host "Tunnel   : VERIFIED ($($matchedLine.ToString().Trim()))" -ForegroundColor Green
Write-Host ''
Write-Host 'In the CabWheel Android app, set the PC IP to:' -ForegroundColor Cyan
Write-Host "  127.0.0.1   (connects to ws://127.0.0.1:$Port)" -ForegroundColor White
Write-Host ''

# 6. Launch Python bridge server in USB mode
$ServerArgs = @()
$ServerArgs += $Python.PrefixArgs
$ServerArgs += @($ServerScript, '--usb', '--port', "$Port")

if ($DryRun) {
    $ServerArgs += '--dry-run'
}
if ($AllowDryRun) {
    $ServerArgs += '--allow-dry-run'
}
if ($PSBoundParameters.ContainsKey('WatchdogMs')) {
    $ServerArgs += @('--watchdog-ms', "$WatchdogMs")
}
if ($VerboseLog) {
    $ServerArgs += '--verbose'
}

Write-Host "Python   : $($Python.Version)"
Write-Host "Command  : $($Python.Executable) $($ServerArgs -join ' ')"
Write-Host ''

Push-Location $RepoRoot
try {
    & $Python.Executable @ServerArgs
    $exitCode = $LASTEXITCODE
}
finally {
    Pop-Location
}

if ($null -ne $exitCode -and $exitCode -ne 0) {
    Write-Host ''
    Write-Host "[ERROR] Server exited with code $exitCode." -ForegroundColor Red
    exit $exitCode
}
