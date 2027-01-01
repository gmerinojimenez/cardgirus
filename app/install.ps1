# Installs Cardgirus for the current user, without administrator rights:
#   irm https://github.com/gmerinojimenez/cardgirus/releases/latest/download/install.ps1 | iex
# The launcher also runs it with -Update to download new versions in the background.
# When it is run from a folder of the application that has data, a new installation starts with a copy of it.
# CARDGIRUS_API replaces the address of the latest release, for the tests.
param([string]$Root = "$env:LOCALAPPDATA\Cardgirus", [switch]$Update, [switch]$NoShortcuts, [switch]$NoStart)
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads very slow
  $versions = "$Root\versions"

  # Returns the installed or downloaded version. A version folder only appears once it is complete.
  function Get-LatestVersion {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $api = if ($env:CARDGIRUS_API) { $env:CARDGIRUS_API } else { 'https://api.github.com/repos/gmerinojimenez/cardgirus/releases/latest' }
    $release = Invoke-RestMethod $api -UseBasicParsing -TimeoutSec 30 -Headers @{ 'User-Agent' = 'cardgirus' }
    if ($release.tag_name -notmatch '^v(\d+\.\d+\.\d+)$') { throw "Unexpected release: $($release.tag_name)" }
    $version = $Matches[1]
    if (Test-Path -LiteralPath "$versions\$version") { return $version }

    $asset = @($release.assets | Where-Object { $_.name -eq 'cardgirus.zip' })[0]
    if (-not $asset -or $asset.digest -notmatch '^sha256:([0-9a-f]{64})$') { throw "Release $version has no package or no checksum" }
    $hash = $Matches[1]
    $tmp = "$versions\tmp-$([guid]::NewGuid().ToString('N'))"
    [void](New-Item -ItemType Directory -Force $tmp)
    try {
      Invoke-WebRequest $asset.browser_download_url -UseBasicParsing -TimeoutSec 300 -OutFile "$tmp\cardgirus.zip"
      if ((Get-FileHash -LiteralPath "$tmp\cardgirus.zip" -Algorithm SHA256).Hash -ne $hash) { throw "The download of $version is damaged" }
      Expand-Archive -LiteralPath "$tmp\cardgirus.zip" -DestinationPath "$tmp\files"
      if ((Get-Content -LiteralPath "$tmp\files\app\VERSION" -Raw).Trim() -ne $version) { throw "The package is not version $version" }
      Move-Item -LiteralPath "$tmp\files" -Destination "$versions\$version"
    } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    return $version
  }

  if ($Update) {
    if (Test-Path -LiteralPath "$Root\no-updates") { return }   # created by the user to turn updates off
    try {
      [void](Get-LatestVersion)
      # Keep the newest version known to work and everything after it.
      $all = @(Get-ChildItem -LiteralPath $versions -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' })
      $good = $all | Where-Object { Test-Path -LiteralPath "$($_.FullName)\ready" } | Sort-Object { [version]$_.Name } | Select-Object -Last 1
      if ($good) { $all | Where-Object { [version]$_.Name -lt [version]$good.Name } | Remove-Item -Recurse -Force }
      Remove-Item -LiteralPath "$Root\update.log" -ErrorAction SilentlyContinue
    } catch { Set-Content -LiteralPath "$Root\update.log" -Value "$(Get-Date -Format s) $_" }   # for example, without internet
    return
  }

  Write-Host 'Instalando / Installing Cardgirus...'
  $version = Get-LatestVersion
  Remove-Item -LiteralPath "$versions\$version\failed" -ErrorAction SilentlyContinue   # installing again gives it another chance
  Copy-Item -LiteralPath "$versions\$version\app\launcher.ps1" -Destination "$Root\launcher.ps1" -Force

  if ($PSScriptRoot -and (Test-Path -LiteralPath "$PSScriptRoot\..\data") -and -not (Test-Path -LiteralPath "$Root\data")) {
    Remove-Item -LiteralPath "$Root\data.importing" -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath "$PSScriptRoot\..\data" -Destination "$Root\data.importing" -Recurse
    Move-Item -LiteralPath "$Root\data.importing" -Destination "$Root\data"
    Write-Host 'Datos copiados / Data copied.'
  }

  $powershell = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Root\launcher.ps1`""
  if (-not $NoShortcuts) {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in 'Desktop', 'Programs') {
      $link = $shell.CreateShortcut("$([Environment]::GetFolderPath($folder))\Cardgirus.lnk")
      $link.TargetPath = $powershell; $link.Arguments = $arguments; $link.WorkingDirectory = $Root
      $link.WindowStyle = 7   # minimized: no console flash
      $link.Save()
    }
  }
  Write-Host "Cardgirus $version instalado / installed: $Root"
  if (-not $NoStart) { Start-Process $powershell -WindowStyle Hidden -ArgumentList $arguments }
}
