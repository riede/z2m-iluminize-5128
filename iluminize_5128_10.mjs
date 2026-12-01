// Zigbee2MQTT external converter for the iluminize 5128.10 roller shutter actuator
// https://github.com/riede/z2m-iluminize-5128
//
// Why this exists
// ---------------
// The built-in definition moves the shutter via genLevelCtrl and reads the
// position from closuresWindowCovering using the Zigbee-standard mapping
// (0 = open, 100 = closed). On the tested device this does not match:
//
//   * currentPositionLiftPercentage is reported as "openness"
//     (0 = closed, 100 = open), i.e. inverted compared to the Zigbee spec.
//   * genLevelCtrl.currentLevel is a command channel, not a position:
//     1-30 % = move down, 31-69 % = stop, 70-100 % = move up, and the level
//     falls back to ~50 % after every move.
//   * Devices set to "tilt blind" mode (windowCoveringType 8) apply the stored
//     tilt angle after every move, which makes a roller shutter drive back
//     by roughly 7 % after reaching its target.
//
// What this converter does
// ------------------------
//   * Reads the position from currentPositionLiftPercentage 1:1.
//   * Ignores genLevelCtrl and genOnOff reports.
//   * Moves via goToLiftPercentage (position, open, close) and stop.
//   * Sets the tilt angle to match the travel direction before every move
//     (up -> 100, down -> 0), so tilt-blind-mode devices stop at the target.
//     Devices in roller shade mode (windowCoveringType 0) ignore the tilt.
//   * Configures lift reporting on (re)configure.
//
// Removal: delete this file and restart Zigbee2MQTT; the built-in definition
// is used again.
//
// Tested with: firmware 2.5.3_r47, Zigbee2MQTT 2.14.3, windowCoveringType 0 and 8.

import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as reporting from "zigbee-herdsman-converters/lib/reporting";

const e = exposes.presets;

const fzLift = {
    cluster: "closuresWindowCovering",
    type: ["attributeReport", "readResponse"],
    convert: (model, msg, publish, options, meta) => {
        const value = msg.data.currentPositionLiftPercentage;
        if (value === undefined || value > 100) return;
        return {position: value, state: value === 0 ? "CLOSE" : "OPEN"};
    },
};

const tzLift = {
    key: ["position", "state"],
    convertSet: async (entity, key, value, meta) => {
        let target;
        if (key === "state") {
            const command = String(value).toLowerCase();
            if (command === "stop") {
                await entity.command("closuresWindowCovering", "stop", {}, {});
                return;
            }
            target = command === "open" || command === "on" ? 100 : 0;
        } else {
            target = Math.max(0, Math.min(100, Math.round(Number(value))));
        }

        // Tilt blind mode: the device applies the stored tilt after each move.
        // A tilt matching the travel direction avoids the drive-back.
        const current = meta.state?.position;
        const tilt = current !== undefined && target > current ? 100 : 0;
        await entity.command("closuresWindowCovering", "goToTiltPercentage", {percentagetiltvalue: tilt}, {});
        await entity.command("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: target}, {});

        return {state: {position: target}};
    },
    convertGet: async (entity, key, meta) => {
        await entity.read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
    },
};

export default {
    zigbeeModel: ["5128.10"],
    model: "5128.10",
    vendor: "Iluminize",
    description: "Zigbee 3.0 roller shutter actuator (external converter: non-inverted lift position, tilt handling)",
    fromZigbee: [fzLift],
    toZigbee: [tzLift],
    exposes: [e.cover_position()],
    configure: async (device, coordinatorEndpoint) => {
        const endpoint = device.getEndpoint(1);
        await reporting.bind(endpoint, coordinatorEndpoint, ["closuresWindowCovering"]);
        await reporting.currentPositionLiftPercentage(endpoint, {max: 3600});
        await endpoint.read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
    },
    ota: true,
};
