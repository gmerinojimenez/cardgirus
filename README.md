# Cardgirus

Training application for old Cardgirus exercise bikes connected through a serial port, on Windows 10/11.
It is an independent replacement for the original program, which was discontinued years ago. The original software
is not included and this project is not affiliated with its makers.

The interface is in Spanish by default and can be switched to English.

![Climbing the Puerto de la Morcuera: animated scene, gap to the personal KOM, power, heart rate, cadence, profile with the KOM of each summit and map](docs/live-route.png)

| Real routes | Workout editor |
|---|---|
| ![List of real routes with their profiles](docs/routes.png) | ![Visual workout editor with draggable blocks](docs/editor.png) |

The same screen in Spanish, about to beat the KOM at the summit:

![Live screen in Spanish, 37 seconds ahead of the personal KOM at the top of the Puerto de la Morcuera](docs/live-route-es.png)

*Screenshots taken with simulated data.*

## Usage

Double-click `Cardgirus.cmd`. There is nothing to install except, if Windows does not do it by itself, the CH340 driver
for the USB-serial adapter. The application looks for the bike on the available ports.

Options: `--sim` (simulated bike), `--com COM4` (fixed port), `--web 8733` (interface port),
`--data folder`, `--no-browser`.

To change the language use the "English" / "Español" button in the sidebar or the selector in *Mis datos* / *My data*.
The choice is saved in the profile.

- **Free ride**, **by power**, **by heart rate** and **routes** (your own profile or a GPX file).
- Twelve real routes (Casa de Campo, Alpe d'Huez, Angliru, Morcuera, a Bustarviejo loop…) in `app/routes.json`.
- Visual editors for workouts (draggable blocks) and routes; GPX import with elevation.
- TSS, IF and normalized power (TrainingPeaks definition), zones, fitness, fatigue and form.
- Personal KOMs: the climbs of every route are detected from its profile, and each summit and the whole route keep your best time.
  During a climb you see the gap to your KOM, to your last time and to your average. They are worked out from the saved
  sessions, so earlier rides count too if they started at the beginning of the route.
- Configurable gearing: chainrings, sprockets and wheel.
- History with charts and TCX export.

## Folders

| Folder | Contents |
|---|---|
| `app/` | The application: `Bike.cs` (protocol and brake), `Engine.cs` (workouts), `LegacyData.cs` (import of old data), `Program.cs` (local server), `index.html`, `styles.css`, `i18n.js` (texts), `app.js`, `charts.js`, `climbs.js` (climbs and KOMs), `scene.js` and `editor.js` (interface), `routes.json` (routes), `Tests.cs` and `fixtures/` (synthetic recordings for the tests) |
| `docs/` | Screenshots for this README |
| `tools/` | Serial port capture and route generation tools |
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

## Route data

Routes © OpenStreetMap contributors (ODbL). Elevation: EU-DEM, Copernicus. Generated with `tools/routes.ps1` and `tools/elevations.ps1`.

## License

The code is released under the [MIT License](LICENSE). The route data in `app/routes.json` comes from OpenStreetMap and
is available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/).
