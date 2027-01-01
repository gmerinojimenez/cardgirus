# Builds the files of a release: cardgirus.zip and install.ps1.
# tools\package.ps1 -Version 1.2.0 [-Out dist]
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version, [string]$Out = "$PSScriptRoot\..\dist")
$ErrorActionPreference = 'Stop'
$source = "$PSScriptRoot\.."
$tmp = Join-Path ([IO.Path]::GetTempPath()) "cardgirus-$([guid]::NewGuid().ToString('N'))"
[void](New-Item -ItemType Directory -Force $Out, "$tmp\app")
try {
  Get-ChildItem "$source\app" -File | Where-Object { $_.Name -notin 'Tests.cs', 'test.ps1', 'climbs.test.js' } | Copy-Item -Destination "$tmp\app"
  Copy-Item "$source\Cardgirus*.cmd", "$source\LICENSE", "$source\README.md" -Destination $tmp
  [IO.File]::WriteAllText("$tmp\app\VERSION", $Version)
  Compress-Archive -Path "$tmp\*" -DestinationPath "$Out\cardgirus.zip" -Force
  Copy-Item "$source\app\install.ps1" -Destination "$Out\install.ps1" -Force
} finally { Remove-Item $tmp -Recurse -Force }
