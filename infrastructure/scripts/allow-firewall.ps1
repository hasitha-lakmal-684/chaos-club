# Lets colleagues on the same network reach Chaos Club on this laptop. Run once, as administrator:
#
#   powershell -ExecutionPolicy Bypass -File infrastructure\scripts\allow-firewall.ps1
#   powershell -ExecutionPolicy Bypass -File infrastructure\scripts\allow-firewall.ps1 -Port 3100
#
# It removes the "Block" rules Windows adds for node.exe when its "Allow access?" prompt is
# dismissed (a block rule beats any allow rule), and allows inbound TCP on the game port from
# private network addresses only (office LAN and VPN; never the internet). "LocalSubnet" is not
# enough: VPN users connect from the VPN's address pool, which is never this laptop's subnet.
# Undo with:  Remove-NetFirewallRule -DisplayName 'Chaos Club (TCP <port>)'
param([int]$Port = 3000)

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Write-Host 'Run this from a PowerShell window opened with "Run as administrator".' -ForegroundColor Yellow
    exit 1
}

# Every node.exe, not just the one on this window's PATH: an administrator window often finds a
# different Node (say the system one) than the one that runs the game (say an fnm one).
$blocks = Get-NetFirewallRule -Direction Inbound -Action Block -ErrorAction SilentlyContinue |
    Where-Object { [IO.Path]::GetFileName([string](($_ | Get-NetFirewallApplicationFilter).Program)) -ieq 'node.exe' }
foreach ($rule in $blocks) {
    $program = ($rule | Get-NetFirewallApplicationFilter).Program
    Write-Host "Removing block rule '$($rule.DisplayName)' for $program"
    $rule | Remove-NetFirewallRule
}

$name = "Chaos Club (TCP $Port)"
Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $Port -RemoteAddress '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16' -Action Allow -Profile Any | Out-Null
Write-Host "Done: colleagues on the office network or VPN can now open Chaos Club on port $Port." -ForegroundColor Green
Write-Host 'If they still cannot connect, company policy or the Wi-Fi may block laptop-to-laptop traffic: ask IT, or try a wired/VPN connection.'
