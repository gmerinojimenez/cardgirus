# Traces the road geometry of each route in app\routes.json, for the 3D view (the routes only keep a point every 100 m, which cuts the bends).
# Writes app\tracks.json: { id: polyline encoded with 5 decimals }. Source: OpenStreetMap, FOSSGIS router.
param([string]$Output = "$PSScriptRoot\..\app\tracks.json", [string]$Only)   # -Only id: replaces only that route
$ErrorActionPreference = 'Stop'; $inv = [Globalization.CultureInfo]::InvariantCulture
$bike = 'angliru', 'casacampo'
function Get-Code([int]$v) { $v = if ($v -lt 0) { -bnot ($v -shl 1) } else { $v -shl 1 }; $s = ''; while ($v -ge 32) { $s += [char]((32 -bor ($v -band 31)) + 63); $v = $v -shr 5 }; $s + [char]($v + 63) }
$tracks = [ordered]@{}
if ($Only) { ([IO.File]::ReadAllText($Output) | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $tracks[$_.Name] = $_.Value } }
foreach ($r in ([IO.File]::ReadAllText("$PSScriptRoot\..\app\routes.json") | ConvertFrom-Json)) {
  if ($Only -and $r.id -ne $Only) { continue }
  $p = @($r.points); $step = [Math]::Max($(if ($r.id -eq "casacampo") { 2 } else { 8 }), [Math]::Ceiling($p.Count / 90))   # the park has shortcuts: more waypoints
  $via = @(for ($i = 0; $i -lt $p.Count - $step / 2; $i += $step) { $p[$i] }) + $p[-1]
  $c = ($via | ForEach-Object { ([double]$_.lo).ToString($inv) + ',' + ([double]$_.la).ToString($inv) }) -join ';'
  $mode = if ($r.id -in $bike) { 'bike' } else { 'car' }
  $t = & curl.exe -sS --fail -m 40 -A 'route-profile-script' "https://routing.openstreetmap.de/routed-$mode/route/v1/driving/${c}?overview=full&geometries=geojson"
  if ($LASTEXITCODE) { throw "$($r.id): curl $LASTEXITCODE" }
  $g = ($t | ConvertFrom-Json).routes[0]; $s = New-Object Text.StringBuilder; $a = 0; $b = 0
  foreach ($q in $g.geometry.coordinates) { $y = [int][Math]::Round($q[1] * 1e5); $x = [int][Math]::Round($q[0] * 1e5); [void]$s.Append((Get-Code ($y - $a))).Append((Get-Code ($x - $b))); $a = $y; $b = $x }
  $tracks[$r.id] = $s.ToString()
  '{0}: {1:N2} km (route {2} km), {3} points' -f $r.id, ($g.distance / 1000), $p[-1].km, $g.geometry.coordinates.Count
  Start-Sleep -Milliseconds 1100
}
[IO.File]::WriteAllText($Output, ($tracks | ConvertTo-Json -Compress))
