/**
 * Example of TELEMETRY: keeps the last 200 things that happened in app.telemetry.log.
 * Nothing leaves the browser. To send it somewhere, use onEntry, for example:
 *   app.telemetry.onEntry = (entry) => socket.send(JSON.stringify(entry));
 */
export const telemetry = {
    id: 'telemetry',
    setup(app) {
        const log = [];
        app.telemetry = { log, onEntry: null };

        const add = (what, detail) => {
            const entry = { time: new Date().toISOString(), what, ...detail };
            log.push(entry);
            if (log.length > 200) { log.shift(); }
            app.telemetry.onEntry?.(entry);
        };
        app.events.on('pick', (p) => add('pick', { kind: p.kind, name: p.name, layer: p.layer?.id ?? null, lat: p.position?.lat, lon: p.position?.lon, height: p.position?.height }));
        app.events.on('layers', ({ layer, change }) => add('layer', { id: layer.id, change }));
        app.events.on('tool', ({ id }) => add('tool', { id }));
    }
};
