# Guided recording of the bike. It only listens: nothing is sent through the port.
param([string]$Port = 'COM4', [switch]$Test)
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'SerialRaw.cs')

$phases = @(
  @('01-still',          6,  'Do not touch anything'),
  @('02-easy',           20, 'Pedal EASY at a steady pace (about 60 rpm)'),
  @('03-fast',           20, 'Pedal FAST at a steady pace (about 90 rpm)'),
  @('04-stop',           10, 'Stop pedalling'),
  @('05-chainring-up',   12, 'Press CHAINRING UP 5 times, once every 2 seconds'),
  @('06-chainring-down', 12, 'Press CHAINRING DOWN 5 times, once every 2 seconds'),
  @('07-sprocket-up',    12, 'Press SPROCKET UP 5 times, once every 2 seconds'),
  @('08-sprocket-down',  12, 'Press SPROCKET DOWN 5 times, once every 2 seconds'),
  @('09-heart-rate',     25, 'Put on the heart rate sensor and pedal easy')
)
$dir = Join-Path (Split-Path $PSScriptRoot) ('captures\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $dir | Out-Null

foreach ($f in $phases) {
  $seconds = $f[1]; $wait = 6
  if ($Test) { $seconds = 1; $wait = 0 }
  Write-Host "`n=== $($f[2]) ===" -ForegroundColor Cyan
  for ($i = $wait; $i -gt 0; $i--) { Write-Host "  starting in $i..." -NoNewline; Write-Host "`r" -NoNewline; Start-Sleep 1 }
  if (-not $Test) { [Console]::Beep(900, 250) }
  Write-Host "  RECORDING for $seconds seconds           " -ForegroundColor Yellow
  $c = [SerialRaw]::Capture($Port, 'baud=19200 parity=N data=8 stop=1 dtr=on rts=on', $seconds * 1000)
  [IO.File]::WriteAllText((Join-Path $dir "$($f[0]).log"), $c.Log.ToString())
  $t = [Text.Encoding]::ASCII.GetString($c.Data)
  $kinds = [regex]::Matches($t, "\x02([^\x02\x03]+)..\x03") | ForEach-Object { $_.Groups[1].Value } | Group-Object
  Write-Host "  $($c.Data.Length) bytes, $(@($kinds).Count) distinct messages" -ForegroundColor Green
  if (-not $Test) { [Console]::Beep(500, 250) }
}
Write-Host "`nDone. Saved in $dir" -ForegroundColor Cyan
