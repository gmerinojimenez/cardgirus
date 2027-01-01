# Builds Resucicleta-Setup.exe with the compiler included in Windows.
# setup\build.ps1 -Version 1.0.0 [-Out dist]
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version, [string]$Out = "$PSScriptRoot\..\dist")
$ErrorActionPreference = 'Stop'
[void](New-Item -ItemType Directory -Force $Out)
$info = Join-Path ([IO.Path]::GetTempPath()) "resucicleta-$([guid]::NewGuid().ToString('N')).cs"
Set-Content $info @"
using System.Reflection;
[assembly: AssemblyTitle("Resucicleta Setup")]
[assembly: AssemblyProduct("Resucicleta")]
[assembly: AssemblyCompany("gmerinojimenez")]
[assembly: AssemblyCopyright("MIT License")]
[assembly: AssemblyVersion("$Version")]
[assembly: AssemblyFileVersion("$Version")]
[assembly: AssemblyInformationalVersion("$Version")]
"@
try {
  & "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize+ `
    "/out:$Out\Resucicleta-Setup.exe" "/win32manifest:$PSScriptRoot\app.manifest" "/resource:$PSScriptRoot\..\app\install.ps1,install.ps1" `
    /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "$PSScriptRoot\Setup.cs" $info
  if ($LASTEXITCODE) { throw 'Resucicleta-Setup.exe could not be compiled' }
} finally { Remove-Item $info }
