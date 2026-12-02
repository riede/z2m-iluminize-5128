# Zigbee2MQTT external converter: iluminize 5128.10 roller shutter actuator

[![CI](https://github.com/riede/z2m-iluminize-5128/actions/workflows/ci.yml/badge.svg)](https://github.com/riede/z2m-iluminize-5128/actions/workflows/ci.yml)

Fixes inverted position reporting, the jumping position value and the
"drive-back" after each move of the **iluminize 5128.10** (Zigbee 3.0 roller
shutter actuator) in Zigbee2MQTT.

> [!IMPORTANT]
> **For roller shutters only — not for venetian / external blinds with
> adjustable slats.** The converter overwrites the tilt angle before every move
> to stop the actuator from driving back, and it does not expose tilt at all.
> If the 5128.10 drives venetian blinds, you lose slat control; use the
> built-in Zigbee2MQTT definition instead.

## Symptoms this solves

- Home Assistant / Zigbee2MQTT shows **open while the shutter is closed** (and vice versa).
- The position **jumps to 50 %** after every move.
- The position slider **moves in the wrong direction** or only knows "up / stop / down".
- After reaching a target (including fully open / fully closed) the shutter
  **drives back by roughly 7–10 %**.

## Background

Findings on the tested devices (firmware `2.5.3_r47`):

| Topic | Observed behaviour |
|---|---|
| `closuresWindowCovering.currentPositionLiftPercentage` | Reported as *openness*: `0` = closed, `100` = open. The Zigbee spec defines the opposite, so the built-in definition shows it inverted. |
| `genLevelCtrl.currentLevel` | A command channel, not a position: 1–30 % = down, 31–69 % = stop, 70–100 % = up. Falls back to ~50 % after each move. |
| `windowCoveringType` | `0` (roller shade) or `8` (tilt blind). In mode `8` the device applies the stored tilt angle after every move, which makes a roller shutter drive back. The attribute is read-only via Zigbee (`NOT_AUTHORIZED`). |
| `goToLiftPercentage` | Works and positions the shutter correctly (target = openness). |

The built-in definition moves via `genLevelCtrl` and reads via
`currentPositionLiftPercentage` with the standard mapping. `invert_cover`
inverts both directions at once, so it cannot fix the mismatch.

## What the converter does

- Reads the position from `currentPositionLiftPercentage` without inversion.
- Ignores `genLevelCtrl` and `genOnOff` reports (no more jumps to 50 %).
- Moves via `goToLiftPercentage` (position, open = 100, close = 0) and `stop`.
- Sets the tilt angle to match the travel direction before each move
  (up → 100, down → 0). Devices in tilt blind mode then stop at the target;
  devices in roller shade mode ignore the tilt.
- Configures reporting for `currentPositionLiftPercentage` on (re)configure.
- Rejects invalid commands (unknown `state`, non-numeric `position`) with an
  error instead of moving the shutter.

## Requirements

- Zigbee2MQTT 2.x (tested with 2.14.3 and 2.14.4).
- External converters enabled. Since Zigbee2MQTT 2.11.0 they are disabled by
  default on new installations: enable `advanced.enable_external_js`
  (Settings → Advanced).

## Installation

**Via the Zigbee2MQTT frontend**

1. Settings → Dev console → External converters.
2. Create a converter named `iluminize_5128_10.mjs` and paste the file content.
3. Save. The log should show `Loaded external converter 'iluminize_5128_10.mjs'`.

**Via file system**

Copy `iluminize_5128_10.mjs` into the `external_converters` folder next to
Zigbee2MQTT's `configuration.yaml` (Home Assistant add-on:
`/homeassistant/zigbee2mqtt/external_converters/`) and restart Zigbee2MQTT.

**After installing**

Reconfigure each 5128.10 once (device page → Reconfigure) so lift reporting is
set up. Alternatively, configure reporting manually:
`closuresWindowCovering` / `currentPositionLiftPercentage`, min 1, max 3600, change 1.

## Removal

Delete the converter (frontend or file) and restart Zigbee2MQTT. The built-in
definition is used again. Reporting settings written to the devices stay in
place and are harmless.

## Known limitations

- **Direction change:** when the direction differs from the previous move, the
  shutter makes a short jog (~7 %) in the new direction before moving. This is
  the tilt being set.
- **Group commands:** a Zigbee group receives a single tilt value. Open/close
  always use the matching tilt; for intermediate positions the average of the
  members' positions decides. Members at very different positions may still
  drive back once.
- **Direct bindings:** commands from remotes bound directly to the actuator
  bypass the converter, so the tilt is not adjusted for those moves.
- **Tilt blind mode is still active.** The clean fix is changing the device to
  roller shade mode by pressing the **Calib. button twice**. Pressing it
  **four times** switches to tilt blind mode. This requires physical access.
- Only tested with firmware `2.5.3_r47`. Other firmware versions may behave
  differently — please report your results.
- External converters can break with Zigbee2MQTT updates. Check the log after
  updating.

## Development

The converter has no build step; the file in this repository is the file you
install. Tests use the Node.js built-in test runner:

```sh
npm ci
npm test
```

- `test/converter.test.mjs`: position mapping, command sequence, tilt
  direction, input validation and `configure`.
- `test/integration.test.mjs`: loads the converter the way Zigbee2MQTT does
  (`addExternalDefinition` → `findByDevice`) and checks that it replaces the
  built-in definition, exposes a plain cover and ignores `genLevelCtrl` /
  `genOnOff`.

`zigbee-herdsman-converters` is pinned in `package.json` to the version shipped
with the tested Zigbee2MQTT release (2.14.4 → 26.139.0). CI runs the tests on
Node 22 and 24 against that pinned version **and** the latest published
version, on every push and weekly. A red `latest` job means an upcoming
Zigbee2MQTT release will probably break the converter. When moving to a newer
Zigbee2MQTT, update the pin to the version it ships
(`npm view zigbee2mqtt@<version> dependencies.zigbee-herdsman-converters`).

## Credits

- Tilt blind / roller shade mode and the "press Calib. twice" hint:
  [deCONZ forum thread](https://forum.phoscon.de/t/iluminize-roller-shutter-direction-and-getting-rid-of-tilt-functionality/4857).
- Built on [zigbee-herdsman-converters](https://github.com/Koenkk/zigbee-herdsman-converters) (MIT).

## License

MIT — see [LICENSE](LICENSE).
