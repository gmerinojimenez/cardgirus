# Installs, updates and recovers from broken releases, with made-up versions served from this computer.
# It uses the simulated bike and a temporary folder. Needs Python for the web server.
# Shortcuts are only tested in GitHub Actions, so as not to replace the real ones.
$ErrorActionPreference = 'Stop'
$work = Join-Path ([IO.Path]::GetTempPath()) "resucicleta test $([guid]::NewGuid().ToString('N'))"   # with spaces, on purpose
$root = "$work\installed"; $site = "$work\site"; $filesPort = 8798; $appPort = 8799
$powershell = "$PSHOME\powershell.exe"
$env:CARDGIRUS_API = "http://127.0.0.1:$filesPort/latest.json"

function Check([string]$name, [bool]$ok) { if (-not $ok) { throw "FAILED $name" }; Write-Host "ok   $name" }
function WaitFor([scriptblock]$condition) {
  for ($i = 0; $i -lt 120; $i++) { try { if (& $condition) { return $true } } catch { }; Start-Sleep -Milliseconds 500 }
  return $false
}
function Publish([string]$version, [switch]$Broken, [switch]$BadChecksum) {
  & "$PSScriptRoot\package.ps1" -Version $version -Out "$site\$version"
  $zip = "$site\$version\resucicleta.zip"
  if ($Broken) {
    Expand-Archive $zip "$work\broken"
    Set-Content "$work\broken\app\Program.cs" 'this does not compile'
    Compress-Archive "$work\broken\*" $zip -Force
  }
  $hash = if ($BadChecksum) { '0' * 64 } else { (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() }
  Copy-Item $zip "$site\$version\cardgirus.zip" -Force
  $assets = foreach ($name in 'resucicleta.zip', 'cardgirus.zip') { @{ name = $name; digest = "sha256:$hash"; browser_download_url = "http://127.0.0.1:$filesPort/$version/$name" } }
  $release = @{ tag_name = "v$version"; assets = @($assets) }
  [IO.File]::WriteAllText("$site\latest.json", (ConvertTo-Json $release -Depth 5))
}
function Update { & $powershell -NoProfile -ExecutionPolicy Bypass -File "$root\updater.ps1" -Update -Root $root }
function Launch { Start-Process $powershell -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$root\launcher.ps1`" --sim --no-browser --web $appPort" }
function Running { (Invoke-WebRequest "http://localhost:$appPort/api/version" -UseBasicParsing -TimeoutSec 5).Content }
function Quit($process) {
  [void](Invoke-WebRequest "http://localhost:$appPort/api/quit" -Method Post -Body '{}' -Headers @{ 'X-Cardgirus' = '1' } -UseBasicParsing)
  if (-not $process.WaitForExit(30000)) { throw 'The launcher did not finish' }
}

[void](New-Item -ItemType Directory -Force $site)
$server = Start-Process python -PassThru -WindowStyle Hidden -ArgumentList "-m http.server $filesPort --bind 127.0.0.1 --directory `"$site`""
$app = $null
try {
  Publish '0.0.1'
  Check 'the test server answers' (WaitFor { Invoke-RestMethod $env:CARDGIRUS_API -UseBasicParsing })

  # As in the README: the text of the script is downloaded and run.
  $install = [scriptblock]::Create((Invoke-RestMethod "http://127.0.0.1:$filesPort/0.0.1/install.ps1" -UseBasicParsing))
  & $install -Root $root -NoStart -NoShortcuts:(-not $env:CI)
  Check 'installed' ((Test-Path "$root\versions\0.0.1\app\VERSION") -and (Test-Path "$root\launcher.ps1"))
  if ($env:CI) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\Resucicleta.lnk")
    Check 'the shortcut opens the launcher' ($link.Arguments -like "*$root\launcher.ps1*")
  }
  Copy-Item "$PSScriptRoot\..\app\install.ps1" "$root\updater.ps1"

  & "$PSScriptRoot\..\setup\build.ps1" -Version '1.2.3' -Out $work
  $exe = "$work\Resucicleta-Setup.exe"; $info = (Get-Item $exe).VersionInfo
  Check 'the setup program has the metadata SignPath checks' ($info.ProductName -eq 'Resucicleta' -and $info.ProductVersion -eq '1.2.3')
  $setup = Start-Process $exe -PassThru -Wait -ArgumentList "--unattended -Root `"$work\from setup`" -NoStart -NoShortcuts"
  Check 'the setup program installs' ($setup.ExitCode -eq 0 -and (Test-Path "$work\from setup\versions\0.0.1\app\VERSION") -and (Test-Path "$work\from setup\launcher.ps1"))
  $api = $env:CARDGIRUS_API; $env:CARDGIRUS_API = "http://127.0.0.1:$filesPort/missing.json"
  $setup = Start-Process $exe -PassThru -Wait -ArgumentList "--unattended -Root `"$work\failed setup`" -NoStart -NoShortcuts"
  $env:CARDGIRUS_API = $api
  Check 'the setup program reports a failure' ($setup.ExitCode -eq 1)

  $app = Launch
  Check 'the installed version starts' (WaitFor { (Running) -eq '0.0.1' })
  Check 'the data is outside the versions' (Test-Path "$root\data\sessions")

  Publish '0.0.2'
  Set-Content "$root\no-updates" ''; Update
  Check 'updates can be turned off' (-not (Test-Path "$root\versions\0.0.2"))
  Remove-Item "$root\no-updates"; Update
  Check 'an update does not touch the running version' ((Test-Path "$root\versions\0.0.2") -and (Running) -eq '0.0.1')
  Quit $app; $app = Launch
  Check 'the update is used on the next start' (WaitFor { (Running) -eq '0.0.2' })
  Check 'the new version is marked as working' (WaitFor { Test-Path "$root\versions\0.0.2\ready" })
  Update
  Check 'old versions are removed' (-not (Test-Path "$root\versions\0.0.1"))

  Publish '0.0.3' -Broken; Update
  Check 'the broken version is downloaded' (Test-Path "$root\versions\0.0.3")
  Quit $app; $app = Launch
  Check 'a broken version falls back to the previous one' (WaitFor { (Running) -eq '0.0.2' })
  Update
  Check 'the version in use is kept' (Test-Path "$root\versions\0.0.2")
  Quit $app; $app = $null
  Check 'the broken version is not tried again' (Test-Path "$root\versions\0.0.3\failed")

  Publish '0.0.4' -BadChecksum; Update
  Check 'a damaged download is rejected' (-not (Test-Path "$root\versions\0.0.4") -and (Get-Content "$root\update.log" -Raw) -match 'damaged')
  Publish '0.0.4'; Update
  Check 'the next release replaces a broken one' ((Test-Path "$root\versions\0.0.4") -and -not (Test-Path "$root\update.log"))
  $app = Launch
  Check 'it starts' (WaitFor { (Running) -eq '0.0.4' })
  Quit $app; $app = $null

  # An installation made by the last version called Cardgirus, with its real installer.
  $localAppData = $env:LOCALAPPDATA; $env:LOCALAPPDATA = "$work\local"; $old = "$env:LOCALAPPDATA\Cardgirus"
  try {
    $links = 'Desktop', 'Programs' | ForEach-Object { [Environment]::GetFolderPath($_) }
    if ($env:CI) { $links | ForEach-Object { Remove-Item "$_\Resucicleta.lnk" } }
    $oldInstall = (New-Object Net.WebClient).DownloadString('https://github.com/gmerinojimenez/cardgirus/releases/download/v1.0.1/install.ps1')
    & ([scriptblock]::Create($oldInstall)) -NoStart -NoShortcuts:(-not $env:CI)
    Check 'Cardgirus 1.0.1 can download new versions' (Test-Path "$old\versions\0.0.4\app\VERSION")
    [void](New-Item -ItemType Directory "$old\data"); Set-Content "$old\data\mine.txt" 'mine'

    Publish '0.0.5'
    & $powershell -NoProfile -ExecutionPolicy Bypass -File "$old\versions\0.0.4\app\install.ps1" -Update -Root $old
    Check 'it keeps updating in its folder' (Test-Path "$old\versions\0.0.5\app\VERSION")
    if ($env:CI) { Check 'its shortcuts are renamed' (-not ($links | Where-Object { (Test-Path "$_\Cardgirus.lnk") -or -not (Test-Path "$_\Resucicleta.lnk") })) }

    Publish '0.0.6'
    $setup = Start-Process $exe -PassThru -Wait -ArgumentList "--unattended -NoStart $(if (-not $env:CI) { '-NoShortcuts' })"
    Check 'installing again reuses that folder and its data' ($setup.ExitCode -eq 0 -and (Test-Path "$old\versions\0.0.6") -and (Test-Path "$old\data\mine.txt") -and -not (Test-Path "$env:LOCALAPPDATA\Resucicleta"))

    Remove-Item $old -Recurse -Force
    $setup = Start-Process $exe -PassThru -Wait -ArgumentList '--unattended -NoStart -NoShortcuts'
    Check 'a new installation uses the new name' ($setup.ExitCode -eq 0 -and (Test-Path "$env:LOCALAPPDATA\Resucicleta\launcher.ps1") -and -not (Test-Path $old))
  } finally { $env:LOCALAPPDATA = $localAppData }
  Write-Host 'ALL PASSED'
} finally {
  if ($app -and -not $app.HasExited) { try { Quit $app } catch { Write-Host "Could not close the application: $_" } }
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
  Start-Sleep 1
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
