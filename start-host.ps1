<#
.SYNOPSIS
  Starts Chaos Club on this laptop for the team.

.DESCRIPTION
  Finds Node.js 22.12 or newer (on PATH, or installed with fnm), installs and builds the first
  time, starts your own AI bridge in a second window if this laptop is paired (so the AI-written
  games work), then starts the host and prints the link to share. Double-click start-host.cmd, or
  run this from PowerShell.

.PARAMETER Build
  Build again first (after pulling new code).

.PARAMETER NoBridge
  Don't start the AI bridge, even if this laptop is paired.

.EXAMPLE
  .\start-host.ps1
.EXAMPLE
  .\start-host.ps1 -Build
.EXAMPLE
  .\start-host.ps1 --min-players 2
  Anything else is passed to the host (see SETUP.md, "Everyday use").
#>
param(
  [switch]$Build,
  [switch]$NoBridge,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$HostArgs
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Write-Step([string]$text) { Write-Host "> $text" -ForegroundColor Cyan }
function Stop-With([string]$text) {
  Write-Host $text -ForegroundColor Red
  exit 1
}

# 1. Node.js 22 (22.12 or newer). Not just "the newest": the database module is compiled for the
#    Node.js that ran `npm install`, and another major version (say 24) can't load it. So: the
#    version pinned in .node-version if fnm has it, else Node 22 on PATH, else the newest fnm Node 22.
$need = [version]'22.12'
function Get-NodeVersion {
  try {
    $v = & node --version 2>$null
    if ($v -match '^v(\d+\.\d+\.\d+)') { return [version]$Matches[1] }
  } catch {}
  return $null
}
$pinned = if (Test-Path -LiteralPath '.node-version') { [version](Get-Content -LiteralPath '.node-version' -TotalCount 1).Trim().TrimStart('v') } else { $null }
$current = Get-NodeVersion
$fnmDir = Join-Path $env:APPDATA 'fnm\node-versions'
$fnmNodes = @(Get-ChildItem -LiteralPath $fnmDir -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '^v\d+\.\d+\.\d+$' } |
  ForEach-Object { [pscustomobject]@{ Version = [version]$_.Name.TrimStart('v'); Dir = $_.FullName } })
$use = $null
if ($pinned -and $current -ne $pinned) { $use = $fnmNodes | Where-Object { $_.Version -eq $pinned } | Select-Object -First 1 }
if (-not $use -and -not ($current -and $current.Major -eq 22 -and $current -ge $need)) {
  $use = $fnmNodes | Where-Object { $_.Version.Major -eq 22 -and $_.Version -ge $need } | Sort-Object Version -Descending | Select-Object -First 1
  if (-not $use) { Stop-With "Chaos Club needs Node.js 22 (22.12 or newer); this laptop has $(if ($current) { "v$current" } else { 'none' }) on PATH. See SETUP.md, step 1." }
}
if ($use) {
  $env:PATH = "$(Join-Path $use.Dir 'installation');$env:PATH"
  Write-Step "Using Node.js v$($use.Version) (fnm)"
}

# 2. Install and build the first time (or with -Build).
if (-not (Test-Path -LiteralPath 'node_modules')) {
  Write-Step 'Installing (first time only; needs the office network or VPN)...'
  & npm install
  if ($LASTEXITCODE -ne 0) { Stop-With 'npm install failed. See SETUP.md, "Something''s not working".' }
}
$built = (Test-Path -LiteralPath 'apps/game-server/dist/main.js') -and
  (Test-Path -LiteralPath 'apps/web/dist/web/browser/index.html') -and
  (Test-Path -LiteralPath 'apps/agent-bridge/dist/chaos-bridge.mjs')
if ($Build -or -not $built) {
  Write-Step 'Building (a minute or two)...'
  & npm run build
  if ($LASTEXITCODE -ne 0) { Stop-With 'The build failed. See the messages above.' }
}

# The database module is compiled for one Node.js version; check it loads before going further.
& node -e "new (require('better-sqlite3'))(':memory:').close()" 2>$null
if ($LASTEXITCODE -ne 0) {
  Stop-With ("The database module doesn't load with Node.js $(& node --version). It was installed with another " +
    "Node.js version. Run:  npm rebuild better-sqlite3  (or delete node_modules and run this script again).")
}

# 3. Your own AI bridge, in a second window, if this laptop is paired.
$bridgeHome = if ($env:CHAOS_BRIDGE_HOME) { $env:CHAOS_BRIDGE_HOME } else { Join-Path $HOME '.chaos-club' }
$paired = Test-Path -LiteralPath (Join-Path $bridgeHome 'bridge.json')
if (-not $NoBridge -and $paired) {
  Write-Step 'Starting your AI bridge in a second window (close it to stop the AI)...'
  $bridge = Join-Path $PSScriptRoot 'apps/agent-bridge/dist/chaos-bridge.mjs'
  # The window inherits this PATH, so it finds the same Node.js. The bridge keeps retrying until
  # the host below is up.
  Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @(
    '-NoExit', '-NoProfile', '-Command',
    "`$Host.UI.RawUI.WindowTitle = 'Chaos Club AI bridge'; node '$bridge' start --provider claude"
  )
} elseif (-not $NoBridge) {
  Write-Host ''
  Write-Host '  Your AI bridge is not paired yet, so games use their built-in content.' -ForegroundColor Yellow
  Write-Host '  For AI-written games: open the link below, sign in, click "Connect your agent" and paste the'
  Write-Host '  two commands it shows into another terminal window (Claude Code must be installed and'
  Write-Host '  signed in). From then on this script starts the bridge for you.'
}

# 4. The host (prints the link to share; Ctrl+C stops it).
Write-Step 'Starting the host...'
& node infrastructure/scripts/host.mjs @HostArgs
exit $LASTEXITCODE
