<#
.SYNOPSIS
    Starts the CabWheel Controller Python WebSocket bridge server.

.DESCRIPTION
    Resolves the repository root relative to this script so it works from any
    working directory, checks that Python is installed, and launches
    server\server.py with any requested options.

.PARAMETER Port
    WebSocket server TCP port. Defaults to 8765.

.PARAMETER DryRun
    Run without creating a ViGEmBus virtual Xbox 360 controller or sending OS
    keyboard events (useful for testing without drivers installed).

.PARAMETER AllowDryRun
    Allow falling back to dry-run mode if ViGEmBus is unavailable.

.PARAMETER WatchdogMs
    Failsafe watchdog timeout in milliseconds (0 disables watchdog; server default is 1500).

.PARAMETER Usb
    Start server with USB / localhost mode enabled (--usb).

.PARAMETER VerboseLog
    Enable verbose diagnostic logging (--verbose).

.EXAMPLE
    .\scripts\start-server.ps1
    Starts the server on port 8765.

.EXAMPLE
    .\scripts\start-server.ps1 -DryRun -VerboseLog
    Starts the server in dry-run mode with verbose logging.

.EXAMPLE
    .\scripts\start-server.ps1 -Port 9000 -WatchdogMs 750
    Starts the server on port 9000 with a 750ms watchdog timeout.
#>

[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8765,

    [switch]$DryRun,

    [switch]$AllowDryRun,

    [ValidateRange(0, 60000)]
    [int]$WatchdogMs = 0,

    [switch]$Usb,

    [switch]$VerboseLog
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Resolve repository root relative to this script (scripts/ -> repo root)
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ServerScript = Join-Path $RepoRoot 'server\server.py'

function Resolve-PythonCommand {
    # Prefer 'python' on PATH, verifying it is not the disabled Microsoft Store stub.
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

if (-not (Test-Path $ServerScript)) {
    Write-Host '[ERROR] Could not find server script:' -ForegroundColor Red
    Write-Host "        $ServerScript" -ForegroundColor Red
    Write-Host '        Make sure this script stays inside the repository scripts\ folder.' -ForegroundColor Yellow
    exit 1
}

$Python = Resolve-PythonCommand
if (-not $Python) {
    Write-Host '[ERROR] Python 3 was not found on your PATH.' -ForegroundColor Red
    Write-Host ''
    Write-Host 'How to fix:' -ForegroundColor Yellow
    Write-Host '  1. Install Python 3.10+ from https://www.python.org/downloads/windows/'
    Write-Host '  2. During setup, check "Add Python to PATH".'
    Write-Host '  3. Open a new PowerShell window and install dependencies:'
    Write-Host '       pip install -r server\requirements.txt'
    exit 1
}

$ServerArgs = @()
$ServerArgs += $Python.PrefixArgs
$ServerArgs += @($ServerScript, '--port', "$Port")

if ($DryRun) {
    $ServerArgs += '--dry-run'
}
if ($AllowDryRun) {
    $ServerArgs += '--allow-dry-run'
}
if ($PSBoundParameters.ContainsKey('WatchdogMs')) {
    $ServerArgs += @('--watchdog-ms', "$WatchdogMs")
}
if ($Usb) {
    $ServerArgs += '--usb'
}
if ($VerboseLog) {
    $ServerArgs += '--verbose'
}

Write-Host '=== CabWheel Controller Server ===' -ForegroundColor Cyan
Write-Host "Python   : $($Python.Version) ($($Python.Executable))"
Write-Host "RepoRoot : $RepoRoot"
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
