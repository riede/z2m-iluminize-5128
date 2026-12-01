// Minimal stand-ins for zigbee-herdsman objects. They only record what the
// converter sends, so tests can assert the exact Zigbee command sequence.

export function createEndpoint(id = 1) {
    const calls = [];
    return {
        ID: id,
        calls,
        async command(cluster, command, payload, options) {
            calls.push({type: "command", cluster, command, payload, options});
        },
        async read(cluster, attributes, options) {
            calls.push({type: "read", cluster, attributes, options});
        },
        async bind(cluster, target) {
            calls.push({type: "bind", cluster, target});
        },
        async configureReporting(cluster, items, options) {
            calls.push({type: "configureReporting", cluster, items, options});
        },
    };
}

export function createDevice({modelID = "5128.10", manufacturerName = "iluminize"} = {}) {
    const endpoint = createEndpoint(1);
    return {
        ieeeAddr: "0x0000000000000001",
        type: "Router",
        modelID,
        manufacturerName,
        powerSource: "Mains (single phase)",
        endpoints: [endpoint],
        getEndpoint: (id) => (id === 1 ? endpoint : undefined),
        endpoint,
    };
}

export function meta(state = {}) {
    return {state, options: {}, message: {}, logger: console, device: createDevice()};
}

export function liftReport(value, type = "attributeReport") {
    return {
        type,
        cluster: "closuresWindowCovering",
        data: {currentPositionLiftPercentage: value},
        endpoint: createEndpoint(1),
        device: createDevice(),
        meta: {},
    };
}
