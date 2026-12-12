# Keeps Postgres, the API, and one public link running on this PC.
# The phone always calls https://nirapad-transit.vercel.app.
param([switch]$Loop)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $root ".tunnel.log"
$state = Join-Path $root ".tunnel-url"
$pidFile = Join-Path $root ".tunnel.pid"
$lock = Join-Path $root ".tunnel.lock"
$exe = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
$site = "https://nirapad-transit.vercel.app"

function Our-Tunnels {
  Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine -like "*.tunnel.log*"
  }
}

function Stop-OtherTunnels {
  Our-Tunnels | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

function Read-TunnelUrl {
  if (-not (Test-Path $log)) { return $null }
  $text = Get-Content $log -Raw -ErrorAction SilentlyContinue
  $matches = [regex]::Matches($text, "https://[a-z0-9-]+\.trycloudflare\.com")
  if ($matches.Count -eq 0) { return $null }
  return $matches[$matches.Count - 1].Value
}

function Test-TunnelHealth([string]$url) {
  try {
    $res = Invoke-WebRequest -Uri "$url/health" -UseBasicParsing -TimeoutSec 20
    return $res.StatusCode -eq 200
  } catch {
    try {
      $uri = [Uri]$url
      $dns = Invoke-RestMethod -Uri "https://dns.google/resolve?name=$([Uri]::EscapeDataString($uri.Host))&type=A" -TimeoutSec 10
      $ip = $dns.Answer | Where-Object { $_.type -eq 1 } | Select-Object -First 1 -ExpandProperty data
      if (-not $ip) { return $false }

      & curl.exe --fail --silent --show-error --connect-timeout 5 --max-time 15 `
        --resolve "$($uri.Host):$($uri.Port):$ip" "$url/health" --output NUL
      return $LASTEXITCODE -eq 0
    } catch {
      Write-KeepLog "tunnel health check failed: $($_.Exception.Message)"
      return $false
    }
  }
}

function Test-Docker {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
  $ok = $LASTEXITCODE -eq 0
  $ErrorActionPreference = $previous
  return $ok
}

function Start-DataStores {
  if (-not (Test-Docker)) {
    if (-not (Get-Process "Docker Desktop" -ErrorAction SilentlyContinue)) {
      Write-KeepLog "Docker was not running; starting Docker Desktop"
      Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    }
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Seconds 5
      if (Test-Docker) { break }
    }
    if (-not (Test-Docker)) { throw "Docker did not start, so the database is offline." }
  }
  $compose = Join-Path $root "docker-compose.yml"
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  docker compose -f $compose up -d db redis 2>$null | Out-Null
  $ErrorActionPreference = $previous
  for ($i = 0; $i -lt 30; $i++) {
    docker exec btrc-db-1 pg_isready -q 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
  }
}

function Test-LocalApi {
  try {
    $res = Invoke-WebRequest -Uri "http://127.0.0.1:4000/health" -UseBasicParsing -TimeoutSec 5
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

function Start-Api {
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
    $_.CommandLine -and (
      $_.CommandLine -like "*dev:backend*" -or
      $_.CommandLine -like "*dev -w backend*" -or
      $_.CommandLine -like "*tsx*watch src/index.ts*"
    )
  } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Seconds 1
  $node = "C:\Program Files\nodejs\node.exe"
  $tsx = Join-Path $root "node_modules\tsx\dist\cli.mjs"
  Start-Process -FilePath $node -WorkingDirectory (Join-Path $root "backend") -WindowStyle Hidden -ArgumentList @(
    $tsx, "watch", "src/index.ts"
  )
}

function Start-Tunnel {
  if (Test-Path $log) { Remove-Item $log -Force -ErrorAction SilentlyContinue }
  $env:TUNNEL_TRANSPORT_PROTOCOL = "http2"
  Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList @(
    "--edge-ip-version", "4",
    "tunnel",
    "--url", "http://127.0.0.1:4000",
    "--no-autoupdate",
    "--retries", "100",
    "--logfile", $log,
    "--loglevel", "info",
    "--pidfile", $pidFile
  )
}

function Read-PublishedOrigin {
  $edge = Join-Path $root ".edge-config.json"
  if (-not (Test-Path $edge)) { return "" }
  try {
    return [string](Get-Content $edge -Raw | ConvertFrom-Json).origin
  } catch {
    return ""
  }
}

function Publish-Origin([string]$url) {
  $saved = ""
  if (Test-Path $state) { $saved = (Get-Content $state -Raw).Trim() }
  if ($url -eq $saved -and $url -eq (Read-PublishedOrigin)) {
    Write-Output "UNCHANGED $url"
    return
  }
  if (Test-Path $lock) {
    $age = (Get-Date) - (Get-Item $lock).LastWriteTime
    if ($age.TotalMinutes -lt 12) { return }
    Remove-Item $lock -Force -ErrorAction SilentlyContinue
  }
  New-Item -ItemType File -Path $lock -Force | Out-Null
  try {
    Set-Location $root
    node scripts/set-origin.mjs $url
    if ($LASTEXITCODE -ne 0) { throw "Could not publish the API address" }
    Set-Content -Path $state -Value $url -NoNewline
    Write-Output "PUBLISHED $url"
  } finally {
    Remove-Item $lock -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-Keep {
if (-not (Test-LocalApi)) {
  Start-DataStores
  Start-Api
  $apiUp = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 2
    if (Test-LocalApi) { $apiUp = $true; break }
  }
  if (-not $apiUp) { throw "The API on port 4000 did not start." }
}

# Leave a live tunnel in place. Replacing it on every pass drops the public
# address before the live site can use it, and sign-in then returns 503.
$running = @(Our-Tunnels)
$current = Read-TunnelUrl
if ($running.Count -eq 1 -and $current) {
  if (Test-TunnelHealth $current) {
    $script:tunnelFailures = 0
    Publish-Origin $current
    return
  }
  # One missed check is usually a network blip. Replacing the tunnel changes the public address.
  $script:tunnelFailures = [int]$script:tunnelFailures + 1
  if ($script:tunnelFailures -lt 2) {
    throw "tunnel check missed; checking again before replacing it"
  }
}
$script:tunnelFailures = 0

Stop-OtherTunnels
Start-Sleep -Seconds 1
Start-Tunnel

$url = $null
for ($i = 0; $i -lt 25; $i++) {
  Start-Sleep -Seconds 2
  $url = Read-TunnelUrl
  if ($url -and (Test-TunnelHealth $url)) { break }
  $url = $null
}
if (-not $url) { throw "The public API link did not come up. The API on port 4000 must already be running." }

Publish-Origin $url
}

$keepLog = Join-Path $root ".keepalive.log"

function Write-KeepLog([string]$text) {
  if ((Test-Path $keepLog) -and (Get-Item $keepLog).Length -gt 1MB) {
    Move-Item $keepLog "$keepLog.old" -Force -ErrorAction SilentlyContinue
  }
  Add-Content -Path $keepLog -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" -ErrorAction SilentlyContinue
}

if ($Loop) {
  $mutex = New-Object System.Threading.Mutex($false, "Global\NirapadTransitKeepAlive")
  if (-not $mutex.WaitOne(0)) { exit 0 }
  Write-KeepLog "keep-alive started"
  $last = Get-Date
  while ($true) {
    $gap = ((Get-Date) - $last).TotalSeconds
    if ($gap -gt 90) {
      Write-KeepLog "resumed after $([int]$gap)s pause (sleep or hibernate)"
      $script:tunnelFailures = 1
    }
    $failed = $false
    try {
      $result = Invoke-Keep
      if ($result -and "$result" -notlike "UNCHANGED*") { Write-KeepLog "$result" }
    } catch {
      $failed = $true
      Write-KeepLog "problem: $($_.Exception.Message)"
    }
    $last = Get-Date
    Start-Sleep -Seconds $(if ($failed) { 5 } else { 20 })
  }
} else {
  Invoke-Keep
}
