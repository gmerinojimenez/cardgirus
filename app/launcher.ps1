# Starts the newest installed version and looks for updates in the background. The installer copies
# this file to the installation folder; updates do not replace it, so keep it small.
# A version that has never worked and does not start is skipped in favour of the previous one.
$ErrorActionPreference = 'Stop'
$powershell = "$PSHOME\powershell.exe"
$versions = @(Get-ChildItem -LiteralPath "$PSScriptRoot\versions" -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' -and -not (Test-Path -LiteralPath "$($_.FullName)\failed") } |
  Sort-Object { [version]$_.Name } -Descending | ForEach-Object { $_.FullName })
if (-not $versions) {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show("Vuelve a instalar la aplicacion / Please install the application again.", 'Resucicleta')
  exit 1
}

# The new version, if any, is used the next time the application starts.
try {
  Start-Process $powershell -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$($versions[0])\app\install.ps1`" -Update -Root `"$PSScriptRoot`""
} catch { }

$skipped = @()
for ($i = 0; $i -lt $versions.Count; $i++) {
  $ready = "$($versions[$i])\ready"   # written by the application once it is running
  $canFallBack = $i + 1 -lt $versions.Count -and -not (Test-Path -LiteralPath $ready)
  $env:CARDGIRUS_FALLBACK = if ($canFallBack) { '1' } else { '' }
  & $powershell -NoProfile -ExecutionPolicy Bypass -File "$($versions[$i])\app\start.ps1" --data "$PSScriptRoot\data" --ready-file $ready @args
  $code = $LASTEXITCODE
  if ($code -eq 0) {
    # An older version worked where these did not: the fault is theirs, do not try them again.
    foreach ($v in $skipped) { Set-Content -LiteralPath "$v\failed" -Value '' }
    exit 0
  }
  if (Test-Path -LiteralPath $ready) { exit $code }
  $skipped += $versions[$i]
}
exit 1
