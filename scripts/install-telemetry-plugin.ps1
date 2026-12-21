<#
.SYNOPSIS
  Prepares the Euro Truck Simulator 2 plugins folder and installs scs-telemetry.dll.

.DESCRIPTION
  Auto-detects the ETS2 install folder (checking D:\Games\Euro Truck Simulator 2
  plus common Steam library locations), creates <ETS2>\bin\win_x64\plugins\ if missing,
  and copies scs-telemetry.dll when -DllPath is supplied. Otherwise prints clear
  instructions for downloading scs-telemetry.dll from RenCloud/scs-sdk-plugin releases.

.PARAMETER Ets2Path
  Optional explicit path to the Euro Truck Simulator 2 root directory.

.PARAMETER DllPath
  Optional path to a downloaded scs-telemetry.dll file to copy into plugins\.
#>
[CmdletBinding()]
param(
  [string]$Ets2Path = "",
  [string]$DllPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Find-Ets2Directory {
  param([string]$ExplicitPath)

  if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
    if (Test-Path -LiteralPath $ExplicitPath -PathType Container) {
      return (Resolve-Path -LiteralPath $ExplicitPath).Path
    }
    throw "Specified -Ets2Path does not exist: $ExplicitPath"
  }

  $candidates = New-Object System.Collections.Generic.List[string]
  $candidates.Add("D:\Games\Euro Truck Simulator 2")
  $candidates.Add("C:\Program Files (x86)\Steam\steamapps\common\Euro Truck Simulator 2")
  $candidates.Add("C:\Program Files\Steam\steamapps\common\Euro Truck Simulator 2")
  $candidates.Add("D:\Steam\steamapps\common\Euro Truck Simulator 2")
  $candidates.Add("D:\SteamLibrary\steamapps\common\Euro Truck Simulator 2")
  $candidates.Add("E:\SteamLibrary\steamapps\common\Euro Truck Simulator 2")
  $candidates.Add("F:\SteamLibrary\steamapps\common\Euro Truck Simulator 2")

  # Inspect Steam registry InstallPath and libraryfolders.vdf if available.
  $steamRegPaths = @(
    "HKCU:\Software\Valve\Steam",
    "HKLM:\SOFTWARE\WOW6432Node\Valve\Steam"
  )
  foreach ($regPath in $steamRegPaths) {
    try {
      $prop = Get-ItemProperty -Path $regPath -ErrorAction SilentlyContinue
      $steamRoot = $null
      if ($null -ne $prop) {
        if ($prop.PSObject.Properties["SteamPath"]) {
          $steamRoot = [string]$prop.SteamPath
        } elseif ($prop.PSObject.Properties["InstallPath"]) {
          $steamRoot = [string]$prop.InstallPath
        }
      }
      if (-not [string]::IsNullOrWhiteSpace($steamRoot)) {
        $steamRoot = $steamRoot -replace "/", "\"
        $candidates.Add((Join-Path $steamRoot "steamapps\common\Euro Truck Simulator 2"))

        $vdfPath = Join-Path $steamRoot "steamapps\libraryfolders.vdf"
        if (Test-Path -LiteralPath $vdfPath -PathType Leaf) {
          $lines = Get-Content -LiteralPath $vdfPath -ErrorAction SilentlyContinue
          foreach ($line in $lines) {
            if ($line -match '"path"\s+"([^"]+)"') {
              $libPath = $Matches[1] -replace "\\\\", "\"
              $candidates.Add((Join-Path $libPath "steamapps\common\Euro Truck Simulator 2"))
            }
          }
        }
      }
    } catch {
      # Continue checking other candidates.
    }
  }

  foreach ($candidate in $candidates) {
    if ([string]::IsNullOrWhiteSpace($candidate)) {
      continue
    }
    if (Test-Path -LiteralPath $candidate -PathType Container) {
      $exePath = Join-Path $candidate "bin\win_x64\eurotrucks2.exe"
      if (Test-Path -LiteralPath $exePath -PathType Leaf) {
        return (Resolve-Path -LiteralPath $candidate).Path
      }
    }
  }

  foreach ($candidate in $candidates) {
    if (-not [string]::IsNullOrWhiteSpace($candidate)) {
      if (Test-Path -LiteralPath $candidate -PathType Container) {
        return (Resolve-Path -LiteralPath $candidate).Path
      }
    }
  }

  return $null
}

$resolvedEts2 = Find-Ets2Directory -ExplicitPath $Ets2Path
if ([string]::IsNullOrWhiteSpace($resolvedEts2)) {
  Write-Host "Could not auto-detect Euro Truck Simulator 2 installation." -ForegroundColor Yellow
  Write-Host "Re-run with -Ets2Path `"<path to Euro Truck Simulator 2>`"." -ForegroundColor Yellow
  exit 1
}

$pluginsDir = Join-Path $resolvedEts2 "bin\win_x64\plugins"
if (-not (Test-Path -LiteralPath $pluginsDir -PathType Container)) {
  New-Item -ItemType Directory -Path $pluginsDir -Force | Out-Null
  Write-Host "Created plugins folder: $pluginsDir" -ForegroundColor Green
} else {
  Write-Host "Plugins folder ready: $pluginsDir" -ForegroundColor Green
}

$destDll = Join-Path $pluginsDir "scs-telemetry.dll"

if (-not [string]::IsNullOrWhiteSpace($DllPath)) {
  if (-not (Test-Path -LiteralPath $DllPath -PathType Leaf)) {
    Write-Host "ERROR: Specified -DllPath was not found: $DllPath" -ForegroundColor Red
    exit 1
  }
  Copy-Item -LiteralPath $DllPath -Destination $destDll -Force
  Write-Host "SUCCESS: Installed scs-telemetry.dll to:" -ForegroundColor Green
  Write-Host "  $destDll" -ForegroundColor Cyan
  Write-Host "Start ETS2 and click OK on the SDK telemetry prompt to enable live data." -ForegroundColor White
  exit 0
}

Write-Host ""
Write-Host "=== ETS2 Live Telemetry Plugin Setup ===" -ForegroundColor Cyan
Write-Host "Detected ETS2 folder : $resolvedEts2"
Write-Host "Target plugins folder: $pluginsDir"
Write-Host ""
if (Test-Path -LiteralPath $destDll -PathType Leaf) {
  Write-Host "scs-telemetry.dll is ALREADY installed at:" -ForegroundColor Green
  Write-Host "  $destDll" -ForegroundColor Cyan
  Write-Host ""
}
Write-Host "Steps to install/update scs-telemetry.dll:" -ForegroundColor Yellow
Write-Host "  1. Open: https://github.com/RenCloud/scs-sdk-plugin/releases"
Write-Host "  2. Download the latest release zip (or Release\win_x64\scs-telemetry.dll)."
Write-Host "  3. Extract scs-telemetry.dll and copy it into:"
Write-Host "       $pluginsDir"
Write-Host "     (Or re-run this script with: -DllPath `"C:\path\to\scs-telemetry.dll`")"
Write-Host "  4. Launch Euro Truck Simulator 2 and accept the SDK notice."
Write-Host "  5. Start the CabWheel Controller bridge — live speed, fuel, RPM, gear, and blinkers"
Write-Host "     will appear automatically on your phone!"
Write-Host ""
