# Samples each track every 100 m, looks up the elevation (EU-DEM 25 m, opentopodata.org), smooths it and writes app\routes.json
# Each text is a (Spanish, English) pair.
param([string]$Raw, [string]$Output, [string]$Only)   # -Only id: adds or replaces only that route
$ErrorActionPreference = 'Stop'; $inv = [Globalization.CultureInfo]::InvariantCulture
$info = [ordered]@{
  casacampo   = @{ name = @('Casa de Campo (Madrid)', 'Casa de Campo (Madrid)'); place = @('Madrid, España', 'Madrid, Spain'); desc = @('Vuelta al parque con sus repechos: Lago, Garabitas y vuelta', 'A lap of the park with its short climbs: Lago, Garabitas and back') }
  alpe        = @{ name = @('Alpe d''Huez', 'Alpe d''Huez'); place = @('Isère, Francia', 'Isère, France'); desc = @('Las 21 curvas míticas del Tour desde Bourg d''Oisans', 'The 21 legendary Tour bends from Bourg d''Oisans') }
  angliru     = @{ name = @('L''Angliru', 'L''Angliru'); place = @('Asturias, España', 'Asturias, Spain'); desc = @('El más temido de la Vuelta, con la Cueña les Cabres', 'The most feared climb of the Vuelta, with the Cueña les Cabres') }
  covadonga   = @{ name = @('Lagos de Covadonga', 'Lakes of Covadonga'); place = @('Asturias, España', 'Asturias, Spain'); desc = @('De Covadonga a los lagos por la Huesera', 'From Covadonga to the lakes via La Huesera') }
  ventoux     = @{ name = @('Mont Ventoux', 'Mont Ventoux'); place = @('Provenza, Francia', 'Provence, France'); desc = @('El gigante de Provenza por Bédoin, con el final lunar', 'The giant of Provence from Bédoin, with its lunar finish') }
  tourmalet   = @{ name = @('Col du Tourmalet', 'Col du Tourmalet'); place = @('Pirineos, Francia', 'Pyrenees, France'); desc = @('Por Luz-Saint-Sauveur y Barèges', 'Via Luz-Saint-Sauveur and Barèges') }
  stelvio     = @{ name = @('Passo dello Stelvio', 'Passo dello Stelvio'); place = @('Tirol del Sur, Italia', 'South Tyrol, Italy'); desc = @('48 curvas desde Prato hasta los 2.758 m', '48 bends from Prato up to 2,758 m') }
  navacerrada = @{ name = @('Puerto de Navacerrada', 'Puerto de Navacerrada'); place = @('Sierra de Guadarrama, España', 'Sierra de Guadarrama, Spain'); desc = @('El clásico madrileño por la M-601', 'The Madrid classic on the M-601') }
  calobra     = @{ name = @('Sa Calobra', 'Sa Calobra'); place = @('Mallorca, España', 'Mallorca, Spain'); desc = @('Del mar al Coll dels Reis por el Nudo de la Corbata', 'From the sea to Coll dels Reis via the Nudo de la Corbata') }
  sanremo     = @{ name = @('Cipressa y Poggio', 'Cipressa and Poggio'); place = @('San Remo, Italia', 'San Remo, Italy'); desc = @('Las dos cotas que deciden la Milán-San Remo', 'The two climbs that decide Milan-San Remo') }
  bustarviejo = @{ name = @('Bustarviejo: Morcuera y Canencia', 'Bustarviejo: Morcuera and Canencia'); place = @('Sierra de Guadarrama, España', 'Sierra de Guadarrama, Spain'); desc = @('Por Miraflores y la Morcuera a Rascafría, Lozoya, Canencia y su puerto, y vuelta por Miraflores', 'Via Miraflores and the Morcuera to Rascafría, Lozoya, Canencia and its pass, returning via Miraflores') }
  morcuera    = @{ name = @('Puerto de la Morcuera', 'Puerto de la Morcuera'); place = @('Sierra de Guadarrama, España', 'Sierra de Guadarrama, Spain'); desc = @('La subida clásica desde Miraflores de la Sierra', 'The classic climb from Miraflores de la Sierra') }
}
# Maximum gradient (%) allowed per 100 m, from the known data of each climb; any excess is spread over the neighbouring segments.
$limit = @{ casacampo=9; alpe=13; angliru=24; covadonga=15; ventoux=12; tourmalet=13; stelvio=12; navacerrada=11; calobra=12; sanremo=9; bustarviejo=12; morcuera=12 }
$trim = @{ angliru = 12.5 }   # final kilometres to keep
$rawTracks = [IO.File]::ReadAllText($Raw) | ConvertFrom-Json
function Get-Texts($p) { [ordered]@{ es = $p[0]; en = $p[1] } }
function Get-Km($a, $b) { $k = [Math]::PI/180; $h = [Math]::Pow([Math]::Sin(($b[1]-$a[1])*$k/2),2) + [Math]::Cos($a[1]*$k)*[Math]::Cos($b[1]*$k)*[Math]::Pow([Math]::Sin(($b[0]-$a[0])*$k/2),2); 12742*[Math]::Asin([Math]::Sqrt($h)) }
$result = New-Object Collections.ArrayList
foreach ($id in @($info.Keys)) {
  if ($Only -and $id -ne $Only) { continue }
  $g = $rawTracks.$id; if (-not $g) { "$id has no track"; continue }
  $m = New-Object Collections.ArrayList; $km = 0.0; $next = 0.0
  for ($i = 0; $i -lt $g.Count - 1; $i++) {
    $d = Get-Km $g[$i] $g[$i+1]
    while ($d -gt 0 -and $next -le $km + $d) { $f = ($next-$km)/$d; [void]$m.Add(@($next, ($g[$i][1]+($g[$i+1][1]-$g[$i][1])*$f), ($g[$i][0]+($g[$i+1][0]-$g[$i][0])*$f))); $next += 0.1 }
    $km += $d
  }
  if ($trim[$id]) { $q = [int]($trim[$id]*10) + 1; if ($m.Count -gt $q) { $m = $m.GetRange($m.Count-$q, $q) } }
  $alt = New-Object Collections.ArrayList
  for ($i = 0; $i -lt $m.Count; $i += 100) {
    $loc = (($m[$i..([Math]::Min($i+99,$m.Count-1))] | ForEach-Object { $_[1].ToString('F6',$inv) + ',' + $_[2].ToString('F6',$inv) }) -join '|')
    $r = Invoke-RestMethod 'https://api.opentopodata.org/v1/eudem25m' -Method Post -ContentType 'application/json' -Body (@{ locations = $loc } | ConvertTo-Json) -TimeoutSec 25
    foreach ($q in $r.results) { [void]$alt.Add([double]$q.elevation) }
    Start-Sleep -Milliseconds 1100
  }
  # Triangular mean over +-300 m: the 25 m model is noisy on slopes with hairpin bends.
  $s = for ($i = 0; $i -lt $alt.Count; $i++) { $v = 0; $w = 0; $n = [Math]::Min(3, [Math]::Min($i, $alt.Count-1-$i)); for ($k = -$n; $k -le $n; $k++) { $p = $n + 1 - [Math]::Abs($k); $v += $alt[$i+$k]*$p; $w += $p }; $v/$w }
  for ($v = 0; $v -lt 400; $v++) { $excess = $false; for ($i = 1; $i -lt $s.Count; $i++) { if ([Math]::Abs($s[$i]-$s[$i-1]) -gt $limit[$id]) { $excess = $true; foreach ($k in ($i-1), $i) { if ($k -gt 0 -and $k -lt $s.Count-1) { $s[$k] = ($s[$k-1]+2*$s[$k]+$s[$k+1])/4 } } } }; if (-not $excess) { break } }
  $climb = 0.0; $mx = 0.0; for ($i = 1; $i -lt $s.Count; $i++) { $climb += [Math]::Max(0, $s[$i]-$s[$i-1]); $mx = [Math]::Max($mx, $s[$i]-$s[$i-1]) }
  $L = ($s.Count-1)*0.1
  '{0,-12} {1,5:N1} km  {2,5:N0} -> {3,5:N0} m  climb {4,5:N0} m  mean {5,4:N1} %  max 100 m {6,4:N1} %' -f $id, $L, $s[0], $s[-1], $climb, (($s[-1]-$s[0])/$L/10), $mx
  $pts = for ($i = 0; $i -lt $s.Count; $i++) { [ordered]@{ km = [Math]::Round($i*0.1,1); alt = [Math]::Round($s[$i],1); la = [Math]::Round($m[$i][1],5); lo = [Math]::Round($m[$i][2],5) } }
  [void]$result.Add([ordered]@{ id = $id; name = Get-Texts $info[$id].name; place = Get-Texts $info[$id].place; type = 'route'; desc = Get-Texts $info[$id].desc; points = @($pts) })
}
if ($Only) { $n = @($result)[0]; $prev = [IO.File]::ReadAllText($Output) | ConvertFrom-Json; $result = @(@($prev | Where-Object { $_.id -ne $n.id }) + $n) }
[IO.File]::WriteAllText($Output, ($result | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false))
