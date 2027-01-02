# Starts the application from source (no executable: Windows Smart App Control blocks unsigned
# .exe files). Options: --sim  --com COM4  --web 8733  --data folder  --no-browser
# --zwift (offer the bike to Zwift)  --zwift-name Name
$ErrorActionPreference = 'Stop'
try {
  Add-Type -Path "$PSScriptRoot\Bike.cs", "$PSScriptRoot\Engine.cs", "$PSScriptRoot\LegacyData.cs", "$PSScriptRoot\Zwift.cs", "$PSScriptRoot\Cadastre.cs", "$PSScriptRoot\Program.cs" `
    -ReferencedAssemblies System, System.Core, System.Web.Extensions, System.Windows.Forms, System.Drawing
  exit [Program]::Main([string[]](@('--app', $PSScriptRoot) + $args))
} catch {
  if ($env:CARDGIRUS_FALLBACK) { exit 1 }   # the launcher will try the previous version
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show("No se ha podido iniciar / Could not start:`n$_", 'Resucicleta')
  exit 1
}
