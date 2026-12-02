// Zigbee2MQTT external converter for the iluminize 5128.10 roller shutter actuator
// https://github.com/riede/z2m-iluminize-5128
// Version: 1.0.1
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
// Tested with: firmware 2.5.3_r47, Zigbee2MQTT 2.14.3 and 2.14.4, windowCoveringType 0 and 8.

import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as reporting from "zigbee-herdsman-converters/lib/reporting";

const e = exposes.presets;

const fzLift = {
    cluster: "closuresWindowCovering",
    type: ["attributeReport", "readResponse"],
    convert: (model, msg, publish, options, meta) => {
        const value = msg.data.currentPositionLiftPercentage;
        // Ignore missing and invalid values (e.g. 0xFF while uncalibrated).
        if (!Number.isInteger(value) || value < 0 || value > 100) return;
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
            if (command === "open" || command === "on") target = 100;
            else if (command === "close" || command === "off") target = 0;
            else throw new Error(`Invalid state '${value}', expected OPEN, CLOSE or STOP`);
        } else {
            const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
            if (typeof number !== "number" || !Number.isFinite(number)) {
                throw new Error(`Invalid position '${value}', expected a number between 0 and 100`);
            }
            target = Math.max(0, Math.min(100, Math.round(number)));
        }

        // Tilt blind mode: the device applies the stored tilt after each move.
        // A tilt matching the travel direction avoids the drive-back.
        // End positions have a fixed direction. For intermediate targets the
        // current position decides; for Zigbee groups the members' positions are
        // used, because the group state only holds the last commanded value.
        let tilt;
        if (target >= 100) tilt = 100;
        else if (target <= 0) tilt = 0;
        else {
            let current = meta.state?.position;
            if (meta.membersState) {
                const positions = Object.values(meta.membersState)
                    .map((s) => s?.position)
                    .filter((p) => Number.isFinite(p));
                if (positions.length > 0) current = positions.reduce((a, b) => a + b, 0) / positions.length;
            }
            tilt = Number.isFinite(current) && target > current ? 100 : 0;
        }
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
