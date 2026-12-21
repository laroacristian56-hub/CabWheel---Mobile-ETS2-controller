<#
.SYNOPSIS
    Configures Windows Defender Firewall rules for ETS2 Phone Controller.

.DESCRIPTION
    Idempotently creates/replaces inbound Windows Defender Firewall rules for:
      - WebSocket server (TCP, default port 8765)
      - Optional offline LAN discovery (UDP, default port 8766)

    By default rules apply to Private and Domain network profiles only.
    Pass -IncludePublic to also allow Public networks (not recommended on
    untrusted Wi-Fi hotspots).

    Must be run from an elevated (Administrator) PowerShell prompt.

.PARAMETER Port
    WebSocket TCP port. Defaults to 8765.

.PARAMETER DiscoveryPort
    Optional LAN discovery UDP port. Defaults to 8766.

.PARAMETER IncludePublic
    Also allow the Public network firewall profile.

.PARAMETER SkipUdp
    Only configure the TCP WebSocket rule and skip the UDP discovery rule.

.EXAMPLE
    .\scripts\setup-firewall.ps1

.EXAMPLE
    .\scripts\setup-firewall.ps1 -Port 8765 -IncludePublic
#>

[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8765,

    [ValidateRange(1, 65535)]
    [int]$DiscoveryPort = 8766,

    [switch]$IncludePublic,

    [switch]$SkipUdp
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdministrator)) {
    $argParts = @(
        '-ExecutionPolicy', 'Bypass',
        '-File', "`"$PSCommandPath`"",
        '-Port', "$Port",
        '-DiscoveryPort', "$DiscoveryPort"
    )
    if ($IncludePublic) { $argParts += '-IncludePublic' }
    if ($SkipUdp) { $argParts += '-SkipUdp' }
    $argString = $argParts -join ' '

    Write-Host '[ERROR] Administrator privileges are required to modify Windows Defender Firewall.' -ForegroundColor Red
    Write-Host ''
    Write-Host 'Run this command in PowerShell to launch elevated:' -ForegroundColor Yellow
    Write-Host "  Start-Process powershell -Verb RunAs -ArgumentList '$argString'" -ForegroundColor White
    Write-Host ''
    Write-Host 'Or right-click PowerShell -> "Run as administrator" and re-run:' -ForegroundColor Yellow
    Write-Host "  .\scripts\setup-firewall.ps1 -Port $Port" -ForegroundColor White
    exit 1
}

if (-not (Get-Command New-NetFirewallRule -ErrorAction SilentlyContinue)) {
    Write-Host '[ERROR] The NetSecurity PowerShell module (New-NetFirewallRule) is unavailable.' -ForegroundColor Red
    Write-Host 'You can add the rules manually from an elevated cmd/PowerShell prompt:' -ForegroundColor Yellow
    $netshProfile = if ($IncludePublic) { 'private,domain,public' } else { 'private,domain' }
    Write-Host "  netsh advfirewall firewall add rule name=`"ETS2 Phone Controller (TCP $Port)`" dir=in action=allow protocol=TCP localport=$Port profile=$netshProfile"
    if (-not $SkipUdp) {
        Write-Host "  netsh advfirewall firewall add rule name=`"ETS2 Phone Controller (UDP $DiscoveryPort)`" dir=in action=allow protocol=UDP localport=$DiscoveryPort profile=$netshProfile"
    }
    exit 1
}

$Profiles = @('Private', 'Domain')
if ($IncludePublic) {
    $Profiles += 'Public'
}

$RulesToCreate = @(
    @{
        DisplayName = "ETS2 Phone Controller (WebSocket TCP $Port)"
        Description = "Allow inbound WebSocket connections from the ETS2 Phone Controller Android app on TCP port $Port."
        Protocol    = 'TCP'
        LocalPort   = $Port
    }
)

if (-not $SkipUdp) {
    $RulesToCreate += @{
        DisplayName = "ETS2 Phone Controller (LAN Discovery UDP $DiscoveryPort)"
        Description = "Allow optional offline LAN discovery for the ETS2 Phone Controller on UDP port $DiscoveryPort."
        Protocol    = 'UDP'
        LocalPort   = $DiscoveryPort
    }
}

Write-Host '=== ETS2 Phone Controller Firewall Setup ===' -ForegroundColor Cyan
Write-Host "Profiles : $($Profiles -join ', ')"
Write-Host ''

foreach ($rule in $RulesToCreate) {
    $existing = @(Get-NetFirewallRule -DisplayName $rule.DisplayName -ErrorAction SilentlyContinue)
    if ($existing.Count -gt 0) {
        Write-Host "Replacing existing rule: $($rule.DisplayName) ..." -ForegroundColor Yellow
        $existing | Remove-NetFirewallRule
    }
    else {
        Write-Host "Creating rule: $($rule.DisplayName) ..."
    }

    New-NetFirewallRule `
        -DisplayName $rule.DisplayName `
        -Description $rule.Description `
        -Direction Inbound `
        -Action Allow `
        -Enabled True `
        -Protocol $rule.Protocol `
        -LocalPort $rule.LocalPort `
        -Profile $Profiles | Out-Null

    Write-Host "  [OK] Allowed Inbound $($rule.Protocol) port $($rule.LocalPort) ($($Profiles -join ', '))" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Active ETS2 Phone Controller firewall rules:' -ForegroundColor Cyan
Get-NetFirewallRule -DisplayName 'ETS2 Phone Controller*' |
    Select-Object DisplayName, Direction, Action, Enabled, Profile |
    Format-Table -AutoSize
