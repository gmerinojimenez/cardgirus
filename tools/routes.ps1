# Downloads real tracks (OpenStreetMap, FOSSGIS router) and saves them as raw JSON for elevations.ps1
param([string]$Output, [string]$Only)   # -Only id: traces only that route
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$inv = [Globalization.CultureInfo]::InvariantCulture
$routes = @(
  @('alpe', 'car', @(45.0575,6.0335, 45.0922,6.0690)),
  @('angliru',   'bike', @(43.2345,-5.8720, 43.2219,-5.9425)),
  @('covadonga', 'car', @(43.3075,-5.0530, 43.2880,-5.0150, 43.2720,-4.9870)),
  @('ventoux',   'car', @(44.1240,5.1800, 44.1736,5.2787)),
  @('tourmalet', 'car', @(42.8722,-0.0030, 42.9082,0.1452)),
  @('stelvio',   'car', @(46.6180,10.5920, 46.5287,10.4530)),
  @('navacerrada','car', @(40.7270,-4.0140, 40.7885,-4.0040)),
  @('calobra',   'car', @(39.8505,2.7995, 39.8300,2.8190)),
  @('sanremo', 'car', @(43.8540,7.9650, 43.8508,7.9308, 43.8355,7.8560, 43.8283,7.8120, 43.8165,7.7760)),
  @('casacampo', 'bike', @(40.4195,-3.7330, 40.4270,-3.7480, 40.4215,-3.7640, 40.4085,-3.7600, 40.4110,-3.7440, 40.4195,-3.7330)),
  @('bustarviejo', 'car', @(40.8567,-3.7067, 40.8110,-3.7690, 40.8270,-3.8330, 40.9050,-3.8790, 40.9500,-3.7910, 40.8720,-3.7640, 40.8110,-3.7690, 40.8567,-3.7067)),
  @('morcuera', 'car', @(40.8110,-3.7690, 40.82858,-3.83303))
)
if ($Only) { $routes = @($routes | Where-Object { $_[0] -eq $Only }) }
$r = @{}
foreach ($x in @($routes)) {
  $c = $x[2]; $p = for ($i = 0; $i -lt $c.Count; $i += 2) { $c[$i+1].ToString($inv) + ',' + $c[$i].ToString($inv) }
  $u = 'https://routing.openstreetmap.de/routed-' + $x[1] + '/route/v1/driving/' + ($p -join ';') + '?overview=full&geometries=geojson&steps=true'
  try {
    $t = & curl.exe -sS --fail -m 25 -A 'route-profile-script' $u; if ($LASTEXITCODE) { throw 'curl ' + $LASTEXITCODE }
    $j = $t | ConvertFrom-Json
    $g = $j.routes[0]; $r[$x[0]] = $g.geometry.coordinates
    $roads = @($g.legs | ForEach-Object { $_.steps } | Where-Object distance -gt 300 | ForEach-Object { "$($_.name) $($_.ref) [$([int]$_.distance)m]" }) -join ' > '
    '{0}: {1:N2} km, {2} points | {3}' -f $x[0], ($g.distance/1000), $g.geometry.coordinates.Count, $roads
  } catch { "$($x[0]): $($_.Exception.Message)" }
  Start-Sleep -Milliseconds 1100
}
[IO.File]::WriteAllText($Output, ($r | ConvertTo-Json -Depth 6 -Compress))
