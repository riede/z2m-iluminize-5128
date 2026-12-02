// Unit tests for the converter logic: position mapping, command sequence,
// tilt direction and configure. Each case corresponds to a behaviour measured
// on real devices (see README "Background").

import assert from "node:assert/strict";
import {describe, it} from "node:test";

import definition from "../iluminize_5128_10.mjs";
import {createDevice, createEndpoint, liftReport, meta} from "./helpers.mjs";

const [fzLift] = definition.fromZigbee;
const [tzLift] = definition.toZigbee;

const commands = (endpoint) => endpoint.calls.filter((c) => c.type === "command").map((c) => [c.command, c.payload]);

async function set(key, value, state = {}) {
    const endpoint = createEndpoint();
    const result = await tzLift.convertSet(endpoint, key, value, meta(state));
    return {endpoint, result, sent: commands(endpoint)};
}

describe("fromZigbee: currentPositionLiftPercentage", () => {
    it("handles reports and read responses of closuresWindowCovering only", () => {
        assert.equal(fzLift.cluster, "closuresWindowCovering");
        assert.deepEqual([...fzLift.type].sort(), ["attributeReport", "readResponse"]);
    });

    it("maps the reported openness 1:1 to position (no inversion)", () => {
        for (const value of [1, 7, 50, 93, 100]) {
            assert.deepEqual(fzLift.convert(definition, liftReport(value), () => {}, {}, meta()), {
                position: value,
                state: "OPEN",
            });
        }
    });

    it("reports 0 as fully closed", () => {
        assert.deepEqual(fzLift.convert(definition, liftReport(0), () => {}, {}, meta()), {position: 0, state: "CLOSE"});
    });

    it("works for read responses as well", () => {
        assert.deepEqual(fzLift.convert(definition, liftReport(42, "readResponse"), () => {}, {}, meta()), {
            position: 42,
            state: "OPEN",
        });
    });

    it("ignores invalid / unknown values (e.g. 0xFF while uncalibrated)", () => {
        for (const value of [101, 255, -1, Number.NaN, "50", null]) {
            assert.equal(fzLift.convert(definition, liftReport(value), () => {}, {}, meta()), undefined, `value ${value}`);
        }
    });

    it("ignores messages without the lift attribute", () => {
        const msg = liftReport(10);
        msg.data = {currentPositionTiltPercentage: 100};
        assert.equal(fzLift.convert(definition, msg, () => {}, {}, meta()), undefined);
    });
});

describe("toZigbee: keys", () => {
    it("handles position and state", () => {
        assert.deepEqual([...tzLift.key].sort(), ["position", "state"]);
    });
});

describe("toZigbee: state commands", () => {
    for (const value of ["OPEN", "open", "ON", "on"]) {
        it(`state ${value} drives to 100 (open)`, async () => {
            const {sent, result} = await set("state", value, {position: 0});
            assert.deepEqual(sent.at(-1), ["goToLiftPercentage", {percentageliftvalue: 100}]);
            assert.deepEqual(result, {state: {position: 100}});
        });
    }

    for (const value of ["CLOSE", "close", "OFF", "off"]) {
        it(`state ${value} drives to 0 (closed)`, async () => {
            const {sent, result} = await set("state", value, {position: 100});
            assert.deepEqual(sent.at(-1), ["goToLiftPercentage", {percentageliftvalue: 0}]);
            assert.deepEqual(result, {state: {position: 0}});
        });
    }

    it("STOP sends only the stop command and no tilt / lift", async () => {
        const {sent, result} = await set("state", "STOP", {position: 30});
        assert.deepEqual(sent, [["stop", {}]]);
        assert.equal(result, undefined);
    });

    it("rejects unknown state values instead of moving", async () => {
        for (const value of ["toggle", "", "up", undefined]) {
            const endpoint = createEndpoint();
            await assert.rejects(tzLift.convertSet(endpoint, "state", value, meta({position: 50})), /state/i);
            assert.equal(endpoint.calls.length, 0, `nothing must be sent for ${value}`);
        }
    });
});

describe("toZigbee: position", () => {
    it("sends the target as goToLiftPercentage (target = openness)", async () => {
        const {sent, result} = await set("position", 40, {position: 10});
        assert.deepEqual(sent.at(-1), ["goToLiftPercentage", {percentageliftvalue: 40}]);
        assert.deepEqual(result, {state: {position: 40}});
    });

    it("clamps to 0..100 and rounds", async () => {
        const cases = [
            [-5, 0],
            [0, 0],
            [12.4, 12],
            [12.5, 13],
            [100, 100],
            [150, 100],
            ["60", 60],
        ];
        for (const [input, expected] of cases) {
            const {sent} = await set("position", input, {position: 50});
            assert.deepEqual(sent.at(-1), ["goToLiftPercentage", {percentageliftvalue: expected}], `input ${input}`);
        }
    });

    it("rejects non-numeric positions instead of sending NaN", async () => {
        for (const value of ["abc", null, undefined, Number.NaN, {}]) {
            const endpoint = createEndpoint();
            await assert.rejects(tzLift.convertSet(endpoint, "position", value, meta({position: 50})), /position/i);
            assert.equal(endpoint.calls.length, 0, `nothing must be sent for ${value}`);
        }
    });
});

describe("toZigbee: tilt matches travel direction (prevents drive-back in tilt blind mode)", () => {
    it("sends tilt before lift", async () => {
        const {sent} = await set("position", 80, {position: 20});
        assert.deepEqual(
            sent.map(([command]) => command),
            ["goToTiltPercentage", "goToLiftPercentage"],
        );
    });

    it("moving up (target > current) sets tilt 100", async () => {
        const {sent} = await set("position", 80, {position: 20});
        assert.deepEqual(sent[0], ["goToTiltPercentage", {percentagetiltvalue: 100}]);
    });

    it("moving down (target < current) sets tilt 0", async () => {
        const {sent} = await set("position", 20, {position: 80});
        assert.deepEqual(sent[0], ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });

    it("same position sets tilt 0", async () => {
        const {sent} = await set("position", 50, {position: 50});
        assert.deepEqual(sent[0], ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });

    it("unknown current position falls back to tilt 0", async () => {
        const {sent} = await set("position", 50, {});
        assert.deepEqual(sent[0], ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });

    it("open from closed sets tilt 100, close from open sets tilt 0", async () => {
        assert.deepEqual((await set("state", "OPEN", {position: 0})).sent[0], [
            "goToTiltPercentage",
            {percentagetiltvalue: 100},
        ]);
        assert.deepEqual((await set("state", "CLOSE", {position: 100})).sent[0], [
            "goToTiltPercentage",
            {percentagetiltvalue: 0},
        ]);
    });

    it("compares against the rounded target", async () => {
        // 50.4 rounds to 50 -> equal to current -> tilt 0, not "up".
        const {sent} = await set("position", 50.4, {position: 50});
        assert.deepEqual(sent[0], ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });
});

describe("toZigbee: end positions use a fixed tilt regardless of state", () => {
    // Regression: a group whose state still said 100 (members had been closed
    // individually) got tilt 0 for "open" and drove back to ~93 %.
    const states = [{}, {position: 0}, {position: 50}, {position: 100}];

    for (const state of states) {
        it(`target 100 sets tilt 100 (state ${JSON.stringify(state)})`, async () => {
            for (const [key, value] of [
                ["position", 100],
                ["position", 150],
                ["state", "OPEN"],
            ]) {
                const {sent} = await set(key, value, state);
                assert.deepEqual(sent, [
                    ["goToTiltPercentage", {percentagetiltvalue: 100}],
                    ["goToLiftPercentage", {percentageliftvalue: 100}],
                ]);
            }
        });

        it(`target 0 sets tilt 0 (state ${JSON.stringify(state)})`, async () => {
            for (const [key, value] of [
                ["position", 0],
                ["position", -5],
                ["state", "CLOSE"],
            ]) {
                const {sent} = await set(key, value, state);
                assert.deepEqual(sent, [
                    ["goToTiltPercentage", {percentagetiltvalue: 0}],
                    ["goToLiftPercentage", {percentageliftvalue: 0}],
                ]);
            }
        });
    }
});

describe("toZigbee: groups use the members' positions for intermediate targets", () => {
    async function setGroup(position, groupState, membersState) {
        const endpoint = createEndpoint();
        await tzLift.convertSet(endpoint, "position", position, {...meta(groupState), membersState});
        return commands(endpoint)[0];
    }

    it("stale group state is ignored when members report a position", async () => {
        // Group state says 100, members are actually closed -> moving up.
        const members = {"0x01": {position: 0}, "0x02": {position: 0}};
        assert.deepEqual(await setGroup(50, {position: 100}, members), ["goToTiltPercentage", {percentagetiltvalue: 100}]);
        // Group state says 0, members are actually open -> moving down.
        const open = {"0x01": {position: 100}, "0x02": {position: 100}};
        assert.deepEqual(await setGroup(50, {position: 0}, open), ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });

    it("uses the average of the members", async () => {
        const members = {"0x01": {position: 20}, "0x02": {position: 60}}; // average 40
        assert.deepEqual(await setGroup(41, {}, members), ["goToTiltPercentage", {percentagetiltvalue: 100}]);
        assert.deepEqual(await setGroup(40, {}, members), ["goToTiltPercentage", {percentagetiltvalue: 0}]);
        assert.deepEqual(await setGroup(39, {}, members), ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });

    it("ignores members without a valid position", async () => {
        const members = {
            "0x01": {position: 20},
            "0x02": undefined,
            "0x03": {},
            "0x04": {position: null},
            "0x05": {position: "80"},
        };
        assert.deepEqual(await setGroup(30, {position: 90}, members), ["goToTiltPercentage", {percentagetiltvalue: 100}]);
    });

    it("falls back to the group state when no member has a position", async () => {
        for (const members of [{}, {"0x01": {}}, {"0x01": undefined}]) {
            assert.deepEqual(await setGroup(30, {position: 10}, members), [
                "goToTiltPercentage",
                {percentagetiltvalue: 100},
            ]);
            assert.deepEqual(await setGroup(30, {position: 90}, members), ["goToTiltPercentage", {percentagetiltvalue: 0}]);
        }
    });

    it("falls back to tilt 0 when neither members nor group have a position", async () => {
        assert.deepEqual(await setGroup(30, {}, {"0x01": {}}), ["goToTiltPercentage", {percentagetiltvalue: 0}]);
    });
});

describe("toZigbee: get", () => {
    it("reads currentPositionLiftPercentage", async () => {
        const endpoint = createEndpoint();
        await tzLift.convertGet(endpoint, "position", meta());
        assert.deepEqual(endpoint.calls, [
            {type: "read", cluster: "closuresWindowCovering", attributes: ["currentPositionLiftPercentage"], options: undefined},
        ]);
    });
});

describe("configure", () => {
    it("binds closuresWindowCovering, sets lift reporting and reads the position", async () => {
        const device = createDevice();
        const coordinatorEndpoint = createEndpoint(1);
        await definition.configure(device, coordinatorEndpoint, definition);

        const calls = device.endpoint.calls;
        assert.deepEqual(
            calls.map((c) => c.type),
            ["bind", "configureReporting", "read"],
        );
        assert.equal(calls[0].cluster, "closuresWindowCovering");
        assert.equal(calls[0].target, coordinatorEndpoint);

        assert.equal(calls[1].cluster, "closuresWindowCovering");
        assert.deepEqual(calls[1].items, [
            {attribute: "currentPositionLiftPercentage", minimumReportInterval: 1, maximumReportInterval: 3600, reportableChange: 1},
        ]);

        assert.deepEqual(calls[2].attributes, ["currentPositionLiftPercentage"]);
    });

    it("does not touch genLevelCtrl or genOnOff", async () => {
        const device = createDevice();
        await definition.configure(device, createEndpoint(1), definition);
        for (const call of device.endpoint.calls) {
            assert.ok(!["genLevelCtrl", "genOnOff"].includes(call.cluster), `unexpected ${call.type} on ${call.cluster}`);
        }
    });
});
