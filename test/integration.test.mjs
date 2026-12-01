// Integration tests against zigbee-herdsman-converters: load the converter the
// same way Zigbee2MQTT does (addExternalDefinition -> findByDevice ->
// prepareDefinition, which validates external definitions) and check that the
// resulting definition replaces the built-in one for a 5128.10.
//
// These tests catch breaking changes in zigbee-herdsman-converters, e.g.
// renamed import paths, changed expose presets or stricter validation.

import assert from "node:assert/strict";
import {after, before, describe, it} from "node:test";

import * as zhc from "zigbee-herdsman-converters";

import definition from "../iluminize_5128_10.mjs";
import {createDevice} from "./helpers.mjs";

const CONVERTER_NAME = "iluminize_5128_10.mjs";

describe("loading in zigbee-herdsman-converters", () => {
    let resolved;

    before(async () => {
        zhc.addExternalDefinition({...definition, externalConverterName: CONVERTER_NAME});
        resolved = await zhc.findByDevice(createDevice());
    });

    after(() => {
        zhc.removeExternalDefinitions(CONVERTER_NAME);
    });

    it("a built-in definition for 5128.10 exists (removal falls back to it)", async () => {
        zhc.removeExternalDefinitions(CONVERTER_NAME);
        try {
            const builtIn = await zhc.findByDevice(createDevice());
            assert.ok(builtIn, "no built-in definition for 5128.10");
            assert.equal(builtIn.model, "5128.10");
            assert.equal(builtIn.externalConverterName, undefined);
        } finally {
            zhc.addExternalDefinition({...definition, externalConverterName: CONVERTER_NAME});
        }
    });

    it("the external definition wins over the built-in one", () => {
        assert.ok(resolved, "definition not found");
        assert.equal(resolved.externalConverterName, CONVERTER_NAME);
        assert.equal(resolved.model, "5128.10");
        assert.equal(resolved.vendor, "Iluminize");
    });

    it("matches regardless of manufacturer name casing", async () => {
        const d = await zhc.findByDevice(createDevice({manufacturerName: "Iluminize"}));
        assert.equal(d.externalConverterName, CONVERTER_NAME);
    });

    it("exposes a cover with state OPEN/CLOSE/STOP and position 0..100", () => {
        const exposes = Array.isArray(resolved.exposes) ? resolved.exposes : resolved.exposes(createDevice(), {});
        const cover = exposes.find((e) => e.type === "cover");
        assert.ok(cover, "no cover expose");

        const state = cover.features.find((f) => f.name === "state");
        assert.deepEqual([...state.values].sort(), ["CLOSE", "OPEN", "STOP"]);

        const position = cover.features.find((f) => f.name === "position");
        assert.equal(position.value_min, 0);
        assert.equal(position.value_max, 100);

        assert.equal(
            cover.features.find((f) => f.name === "tilt"),
            undefined,
            "tilt must not be exposed",
        );
    });

    it("position and state are handled by this converter, not a generic one", () => {
        for (const key of ["position", "state"]) {
            const handlers = resolved.toZigbee.filter((c) => c.key.includes(key));
            assert.equal(handlers.length, 1, `${key}: ${handlers.length} handlers`);
            assert.equal(handlers[0], definition.toZigbee[0]);
        }
    });

    it("no converter reacts to genLevelCtrl or genOnOff (no jumps to 50 %)", () => {
        for (const converter of resolved.fromZigbee) {
            assert.ok(!["genLevelCtrl", "genOnOff"].includes(converter.cluster), `unexpected fz for ${converter.cluster}`);
        }
    });

    it("keeps configure and OTA", () => {
        assert.equal(typeof resolved.configure, "function");
        assert.ok(resolved.ota);
    });
});
