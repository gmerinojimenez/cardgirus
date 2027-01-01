# Cardgirus

Training application for old Cardgirus exercise bikes connected through a serial port, on Windows 10/11.
It is an independent replacement for the original program, which was discontinued years ago. The original software
is not included and this project is not affiliated with its makers.

The interface is in Spanish by default and can be switched to English.

![Climbing the Puerto de la Morcuera: animated scene, gap to the personal KOM, power, heart rate, cadence, profile with the KOM of each summit and map](docs/live-route.png)

![3D view climbing Alpe d'Huez: the cyclist on the real road and terrain, with power, heart rate, cadence, speed, gradient, minimap and profile on top](docs/3d-view.jpg)

*3D view of the routes (proof of concept).*

| Real routes | Workout editor |
|---|---|
| ![List of real routes with their profiles](docs/routes.png) | ![Visual workout editor with draggable blocks](docs/editor.png) |

*Screenshots taken with simulated data.*

## Usage

### Install

Open PowerShell from the Start menu, paste this line and press Enter. Administrator rights are not needed:

```powershell
irm https://github.com/gmerinojimenez/cardgirus/releases/latest/download/install.ps1 | iex
```

It creates shortcuts on the desktop and in the Start menu. If Windows does not do it by itself, install also the CH340
driver for the USB-serial adapter. The application looks for the bike on the available ports.

Every time it starts, the application looks for a new version on GitHub and downloads it in the background; it is used on
the next start. If a new version does not start, the previous one is used. Without internet it works as usual.

Everything is in `%LOCALAPPDATA%\Cardgirus`; your profile and sessions are in its `data` folder, which updates never touch.
`update.log` appears there if the last update check failed. To uninstall, close the application and delete that folder
(copy `data` first if you want to keep it) and the two shortcuts.

**If you already used Cardgirus from a folder**, get the latest source in that folder and run this from it instead. The
installation starts with a copy of its `data`, unless it already has its own:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File app\install.ps1
```

### Run from source

Download the code and double-click `Cardgirus.cmd`. This copy keeps its data in its own folder and does not update itself.

Options: `--sim` (simulated bike), `--com COM4` (fixed port), `--web 8733` (interface port),
`--data folder`, `--no-browser`.

To change the language use the "English" / "Español" button in the sidebar or the selector in *Mis datos* / *My data*.
The choice is saved in the profile.

- **Free ride**, **by power**, **by heart rate** and **routes** (your own profile or a GPX file).
- Twelve real routes (Casa de Campo, Alpe d'Huez, Angliru, Morcuera, a Bustarviejo loop…) in `app/routes.json`.
- **3D view** of the routes (proof of concept), see [below](#3d-view).
- Visual editors for workouts (draggable blocks) and routes; GPX import with elevation.
- TSS, IF and normalized power (TrainingPeaks definition), zones, fitness, fatigue and form.
- Personal KOMs: the climbs of every route are detected from its profile, and each summit and the whole route keep your best time.
  During a climb you see the gap to your KOM, to your last time and to your average. They are worked out from the saved
  sessions, so earlier rides count too if they started at the beginning of the route.
- Configurable gearing: chainrings, sprockets and wheel.
- History with charts and TCX export.

### 3D view

Ride a route through its real landscape: terrain, aerial photos, woods, buildings and the bends of the road come from public map services (see [Route data](#route-data)).

- **Preview**: open a route and press *Vista 3D* / *3D view*. It rides by itself at ×1, ×4 or ×15; tap the profile to jump to a point.
  Power and speed are estimates at 75 % of your FTP, and there is no heart rate.
- **Live**: press the same button during a route. The figures are those of the bike, with the gap to your KOM.
- Press `C` to change the camera (behind, close, rider, drone, TV), drag to look around, use the wheel to zoom and `Esc` to leave.

It needs internet and a graphics card with WebGL 2. The quality drops by itself if the card is slow. On a computer with two graphics
cards, Windows may give the browser the slow one: choose the other for Edge in *Settings > System > Display > Graphics*.
Trees, houses and roadside items are generic models, not copies of the real ones.

## Folders

| Folder | Contents |
|---|---|
| `app/` | The application: `Bike.cs` (protocol and brake), `Engine.cs` (workouts), `LegacyData.cs` (import of old data), `Program.cs` (local server), `index.html`, `styles.css`, `i18n.js` (texts), `app.js`, `charts.js`, `climbs.js` (climbs and KOMs), `scene.js` and `editor.js` (interface), `viewer3d.js`, `world3d.js` and `props3d.js` (3D view), `three.*.js` ([three.js](https://threejs.org) r188, MIT), `tracks.json` (road geometry for the 3D view), `routes.json` (routes), `install.ps1` (installer and updater), `launcher.ps1` (starts the installed version), `Tests.cs` and `fixtures/` (synthetic recordings for the tests) |
| `docs/` | Screenshots for this README |
| `tools/` | Serial port capture, route generation and release packaging tools |
| `data/` | Profile, own workouts and saved sessions. Created on first run, ignored by git |
| `captures/` | Serial port recordings made with `tools/record.ps1`. Ignored by git |

Early versions stored their data in `datos/` with Spanish names. If that folder exists and `data/` does not,
the data is imported on startup and the old folder is left untouched.

It runs from source through PowerShell because Windows Smart App Control blocks unsigned executables.

## Translations

Every interface text is in `app/i18n.js` as `key: [Spanish, English]`; the names and descriptions of the routes are in
`app/routes.json`. The server sends status and error codes, which the interface translates.

## Protocol

19200 baud, 8N1. Frame: `STX (02)` + `@` + body in ASCII hexadecimal + XOR of all the characters (2 hex digits) + `ETX (03)`.

| Message from the bike | Meaning |
|---|---|
| `@63nnnn` | Time between pulses in units of 0.5 ms, 4 per turn. rpm = 30024 / n |
| `@73nnnn` | Time without pulses so far (`FFFF`: stopped) |
| `@75nn` | Heart rate in beats per minute, beat by beat |
| `@62nn` | Buttons: 01 chainring +, 02 chainring −, 03 sprocket +, 04 sprocket − |
| `@70nn` | Every second. Unconfirmed; possibly an averaged heart rate |
| `@6E…` | Serial number, in reply to byte `11` |

The PC answers `06` to each frame. For the brake it sends `@nn` (setting `00`–`FF`) and the bike replies `06`.
The bike does not send watts: they are calculated from the brake setting and the cadence (`Brake.Watts`).

The CH340 driver 3.9.2024.9 returns error 31 when setting the baud rate on some adapters, although it does apply it;
that is why the Windows API is used instead of `System.IO.Ports`.

## Tests

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File app\test.ps1
```

The climb and KOM calculations are tested separately, with Node: `node app/climbs.test.js`.

`tools\test-install.ps1` tests the installation, the updates and the recovery from a broken version (it needs Python).
GitHub Actions runs all of them on Windows for every pull request.

## Publishing a version

Push a tag with the version number. If the tests pass, GitHub Actions publishes the release and the installed copies
download it the next time they start:

```
git tag v1.2.0
git push origin v1.2.0
```

## Route data

Routes © OpenStreetMap contributors (ODbL). Elevation: EU-DEM, Copernicus. Generated with `tools/routes.ps1` and `tools/elevations.ps1`.
The road geometry in `app/tracks.json` has the same source and is generated with `tools/tracks.ps1`.

The 3D view downloads, only while it is open, the area around the route: elevation from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/),
map from [OpenFreeMap](https://openfreemap.org) (© OpenStreetMap contributors) and aerial photos from PNOA (Spain, CC-BY 4.0 scne.es), IGN (France) or
Esri World Imagery (elsewhere). Those services can therefore see which area you are viewing, also for your own GPX files.

## License

The code is released under the [MIT License](LICENSE). The route data in `app/routes.json` and `app/tracks.json` comes from OpenStreetMap and
is available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/).
