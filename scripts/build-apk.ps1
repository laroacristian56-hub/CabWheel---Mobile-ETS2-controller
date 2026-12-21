<#
.SYNOPSIS
    Builds the CabWheel Controller Capacitor Android debug APK.

.DESCRIPTION
    Runs the offline-friendly Android APK build pipeline:
      1. npm run build          (in app\)
      2. npx cap sync android   (in app\)
      3. .\gradlew.bat assembleDebug (in app\android\)

    Checks JAVA_HOME and ANDROID_HOME (falling back to C:\Android when unset
    and present). Prints the exact path to app-debug.apk and optionally
    installs it to a connected phone via ADB when -Install is specified.

.PARAMETER Install
    Install the built APK onto a connected Android device using "adb install -r".

.PARAMETER Serial
    Optional Android device serial when installing with multiple devices attached.

.PARAMETER Offline
    Pass --offline to Gradle (requires dependencies to already be cached locally).

.EXAMPLE
    .\scripts\build-apk.ps1

.EXAMPLE
    .\scripts\build-apk.ps1 -Offline -Install
#>

[CmdletBinding()]
param(
    [switch]$Install,

    [string]$Serial = '',

    [switch]$Offline
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$AppDir = Join-Path $RepoRoot 'app'
$AndroidDir = Join-Path $AppDir 'android'
$GradleWrapper = Join-Path $AndroidDir 'gradlew.bat'
$ApkPath = Join-Path $AndroidDir 'app\build\outputs\apk\debug\app-debug.apk'

function Resolve-JavaHome {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
        return $env:JAVA_HOME
    }

    $candidates = @(
        'C:\Program Files\Android\Android Studio\jbr'
    )

    $searchRoots = @(
        'C:\Program Files\Eclipse Adoptium',
        'C:\Program Files\Microsoft',
        'C:\Program Files\Java'
    )

    foreach ($root in $searchRoots) {
        if (Test-Path $root) {
            $jdks = Get-ChildItem -Path $root -Directory -Filter 'jdk*' -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending
            foreach ($jdk in $jdks) {
                $candidates += $jdk.FullName
            }
        }
    }

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path (Join-Path $candidate 'bin\java.exe'))) {
            return $candidate
        }
    }

    return $null
}

function Resolve-AndroidHome {
    if ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) {
        return $env:ANDROID_HOME
    }
    if ($env:ANDROID_SDK_ROOT -and (Test-Path $env:ANDROID_SDK_ROOT)) {
        return $env:ANDROID_SDK_ROOT
    }

    $candidates = @(
        'C:\Android'
    )
    if ($env:LOCALAPPDATA) {
        $candidates += (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
    }

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }

    return $null
}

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

Write-Host '=== CabWheel Controller APK Build ===' -ForegroundColor Cyan

# Validate directories
if (-not (Test-Path $AppDir)) {
    Write-Host "[ERROR] App directory not found: $AppDir" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path (Join-Path $AppDir 'node_modules'))) {
    Write-Host '[ERROR] app\node_modules is missing.' -ForegroundColor Red
    Write-Host '        Install frontend dependencies first (requires internet once):' -ForegroundColor Yellow
    Write-Host '          cd app'
    Write-Host '          npm install'
    exit 1
}

$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npmCmd) {
    Write-Host '[ERROR] npm was not found on PATH. Install Node.js 18+ and re-run.' -ForegroundColor Red
    exit 1
}

$npxCmd = Get-Command npx -ErrorAction SilentlyContinue
if (-not $npxCmd) {
    Write-Host '[ERROR] npx was not found on PATH. Install Node.js 18+ and re-run.' -ForegroundColor Red
    exit 1
}

# Validate / fallback JAVA_HOME
$resolvedJava = Resolve-JavaHome
if (-not $resolvedJava) {
    Write-Host '[ERROR] JAVA_HOME is not set and no JDK installation was found.' -ForegroundColor Red
    Write-Host '        Install JDK 17+ (or Android Studio, which bundles JBR) and set JAVA_HOME.' -ForegroundColor Yellow
    exit 1
}
$env:JAVA_HOME = $resolvedJava
Write-Host "JAVA_HOME    : $env:JAVA_HOME"

# Validate / fallback ANDROID_HOME
$resolvedAndroid = Resolve-AndroidHome
if (-not $resolvedAndroid) {
    Write-Host '[ERROR] ANDROID_HOME is not set and neither C:\Android nor %LOCALAPPDATA%\Android\Sdk exists.' -ForegroundColor Red
    Write-Host '        Install Android SDK (via Android Studio or commandlinetools) and set ANDROID_HOME.' -ForegroundColor Yellow
    exit 1
}
$env:ANDROID_HOME = $resolvedAndroid
$env:ANDROID_SDK_ROOT = $resolvedAndroid
Write-Host "ANDROID_HOME : $env:ANDROID_HOME"

if (-not (Test-Path $GradleWrapper)) {
    Write-Host "[ERROR] Gradle wrapper not found: $GradleWrapper" -ForegroundColor Red
    Write-Host '        Initialize the Capacitor Android project first:' -ForegroundColor Yellow
    Write-Host '          cd app'
    Write-Host '          npx cap add android'
    exit 1
}

Write-Host ''

# Step 1: Web build
Write-Host '[1/3] Building web assets (npm run build)...' -ForegroundColor Cyan
Push-Location $AppDir
try {
    & $npmCmd.Source run build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] 'npm run build' failed with exit code $LASTEXITCODE." -ForegroundColor Red
        exit $LASTEXITCODE
    }

    # Step 2: Capacitor sync (use --no-install so npx stays offline)
    Write-Host ''
    Write-Host '[2/3] Syncing Capacitor Android project (npx cap sync android)...' -ForegroundColor Cyan
    & $npxCmd.Source --no-install cap sync android
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] 'npx cap sync android' failed with exit code $LASTEXITCODE." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}
finally {
    Pop-Location
}

# Step 3: Gradle assembleDebug
Write-Host ''
$gradleArgs = @('assembleDebug')
if ($Offline) {
    $gradleArgs += '--offline'
}
Write-Host "[3/3] Compiling debug APK (.\gradlew.bat $($gradleArgs -join ' '))..." -ForegroundColor Cyan

Push-Location $AndroidDir
try {
    & $GradleWrapper @gradleArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] Gradle build failed with exit code $LASTEXITCODE." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}
finally {
    Pop-Location
}

if (-not (Test-Path $ApkPath)) {
    Write-Host "[ERROR] Build completed but APK was not found at: $ApkPath" -ForegroundColor Red
    exit 1
}

$apkInfo = Get-Item $ApkPath
$sizeMb = [Math]::Round($apkInfo.Length / 1MB, 2)
Write-Host ''
Write-Host '=== Build Succeeded ===' -ForegroundColor Green
Write-Host "APK Path : $($apkInfo.FullName)" -ForegroundColor White
Write-Host "Size     : $sizeMb MB"
Write-Host "Modified : $($apkInfo.LastWriteTime)"

# Optional ADB install
if ($Install) {
    Write-Host ''
    Write-Host 'Installing APK to connected Android device...' -ForegroundColor Cyan
    $adbExe = Resolve-AdbPath
    if (-not $adbExe) {
        Write-Host '[ERROR] adb.exe not found on PATH or at C:\Android\platform-tools\adb.exe.' -ForegroundColor Red
        Write-Host '        Install manually by copying the APK above to your phone.' -ForegroundColor Yellow
        exit 1
    }

    $installArgs = @()
    if ($Serial) {
        $installArgs += @('-s', $Serial)
    }
    $installArgs += @('install', '-r', $apkInfo.FullName)

    & $adbExe @installArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] 'adb install -r' failed with exit code $LASTEXITCODE." -ForegroundColor Red
        Write-Host '        Verify USB Debugging is enabled and the phone is authorized ("adb devices").' -ForegroundColor Yellow
        exit $LASTEXITCODE
    }

    Write-Host '[OK] APK installed successfully.' -ForegroundColor Green
}
