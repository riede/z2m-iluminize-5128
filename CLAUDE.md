# CLAUDE.md

Context for Claude Code when working in this repository.

## What this is

A single-file Zigbee2MQTT external converter (`iluminize_5128_10.mjs`) for the
iluminize 5128.10 roller shutter actuator. There is no build step: the file in
the repo is exactly what users paste into Zigbee2MQTT. Everything else (tests,
CI, `package.json`) exists only to keep that file correct.

The converter is meant for **roller shutters**, not venetian blinds: it
overwrites the tilt angle on every move and does not expose tilt.

## Device behaviour (measured on real hardware, fw 2.5.3_r47)

These facts drive every design decision. Don't "fix" code back towards the
Zigbee spec or the built-in Zigbee2MQTT definition without new measurements.

- `currentPositionLiftPercentage` is **openness**: 0 = closed, 100 = open
  (inverted compared to the Zigbee spec). The converter maps it 1:1.
- `genLevelCtrl.currentLevel` is a command channel (1–30 % down, 31–69 % stop,
  70–100 % up) that falls back to ~50 % after each move. It is not a position;
  `genLevelCtrl` and `genOnOff` reports must stay ignored.
- `goToLiftPercentage` positions correctly (target = openness).
- `windowCoveringType` is 0 (roller shade) or 8 (tilt blind) and is read-only
  via Zigbee. It can only be switched on the device: press the Calib button
  2× for roller shade mode (0), 4× for tilt blind mode (8).
- In tilt blind mode the actuator applies the stored tilt after every move:
  tilt 0 drives back ~7 % after moving **up**, tilt 100 after moving **down**.
  So before each move the converter sends a tilt matching the direction
  (up → 100, down → 0). Roller shade mode ignores tilt.
- `invert_cover` inverts read and write together and cannot fix this.

## Tilt direction logic (`tzLift.convertSet`)

- Target 100 → tilt 100, target 0 → tilt 0, always (end positions have a fixed
  direction; independent of state).
- Intermediate targets: compare with the current position. For groups,
  `meta.state` is the group's state and only holds the last value commanded to
  the group, so the average of `meta.membersState[*].position` is used, falling
  back to `meta.state.position`, then to tilt 0.
- Tilt is always sent **before** lift.
- Invalid `state` / `position` values throw and send nothing.

History: comparing target 100 with a stale group state of 100 sent tilt 0 and
made groups drive back to ~93 % (issue #4, PR #3).

## Commands

```sh
npm ci
npm test                                   # node:test, test/**/*.test.mjs
node --test --experimental-test-coverage \
  --test-coverage-include=iluminize_5128_10.mjs "test/**/*.test.mjs"
```

Check against the newest zigbee-herdsman-converters without changing the lock:

```sh
npm install --no-save zigbee-herdsman-converters@latest && npm test && npm ci
```

## Tests

- `test/converter.test.mjs`: unit tests with mocked endpoints (`test/helpers.mjs`
  records `command` / `read` / `bind` / `configureReporting` calls).
- `test/integration.test.mjs`: loads the converter the way Zigbee2MQTT does
  (`addExternalDefinition` → `findByDevice` → `prepareDefinition`) and checks it
  wins over the built-in definition.
- Coverage of `iluminize_5128_10.mjs` is 100 %; keep it there.
- For a bug fix, add a regression test and confirm it fails against the old code.
- Tests only verify the commands sent. Device behaviour can only be confirmed
  on hardware by the maintainer: for any change that affects what is sent to
  the device, provide a hardware test checklist and wait for the result before
  opening the PR.

## Dependencies and CI

- `zigbee-herdsman-converters` is pinned to the version shipped with the tested
  Zigbee2MQTT release (2.14.3 → 26.125.0). Bump it only together with the
  tested Zigbee2MQTT version:
  `npm view zigbee2mqtt@<version> dependencies.zigbee-herdsman-converters`.
- CI (`.github/workflows/ci.yml`): Node 22/24 × zhc pinned/latest, on push, PR
  and weekly. Only the **pinned** jobs are required; `latest` jobs warn about
  upcoming breakage but don't block.
- Dependabot updates GitHub Actions only.

## Workflow

- `main` is protected by a ruleset: no direct pushes, PR required, pinned CI
  jobs must pass, branch must be up to date. Merged branches are deleted
  automatically.
- Work on a branch, commit, push, open a PR. **Never merge** — the maintainer
  merges.
- Link PRs to issues with `Fixes #<n>`.
- Repository content (code, comments, README, commits, issues, PRs) is in
  English.

## Conventions

- Plain ESM JavaScript, 4-space indent, double quotes, no dependencies beyond
  `zigbee-herdsman-converters` imports that Zigbee2MQTT provides at runtime.
- Keep the header comment in `iluminize_5128_10.mjs` and the README
  ("What the converter does", "Known limitations") in sync with behaviour
  changes.
- Users update the converter in Zigbee2MQTT under the **same file name**;
  Zigbee2MQTT reloads it without restart. `configure` only runs on
  "Reconfigure" (the definition has no `version`).

## Releases

- Semantic versioning: PATCH for fixes, MINOR for new behaviour or options
  (e.g. new exposes, changed `configure`), MAJOR for breaking changes such as
  a different position mapping.
- Bump the version in the `// Version:` header line of `iluminize_5128_10.mjs`
  and in `package.json` (`npm install --package-lock-only` updates the lock)
  via a PR. Don't add a `version` field to the definition: Zigbee2MQTT would
  then reconfigure every device on each version change.
- After the PR is merged: `gh release create vX.Y.Z iluminize_5128_10.mjs
  --target main`, with English release notes and the converter file attached.
