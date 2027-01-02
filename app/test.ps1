# Protocol, brake, engine and data import tests. They never touch the serial port.
# -Captures folder: replays your own recordings (made with tools\record.ps1) instead of the synthetic ones.
param([string]$Captures = "$PSScriptRoot\fixtures")
$ErrorActionPreference = 'Stop'
Add-Type -Path "$PSScriptRoot\Bike.cs", "$PSScriptRoot\Engine.cs", "$PSScriptRoot\LegacyData.cs", "$PSScriptRoot\Zwift.cs", "$PSScriptRoot\Cadastre.cs", "$PSScriptRoot\Tests.cs" `
  -ReferencedAssemblies System, System.Core, System.Web.Extensions
exit [Tests]::Main([string[]]@($Captures))
