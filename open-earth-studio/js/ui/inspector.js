import { el, formatDegrees, formatMetres } from './dom.js';

/**
 * Shows what was clicked. Add a button for your own feature:
 *   app.inspector.addAction({ label: 'Send to my tool', when: (pick) => pick.kind === 'feature', run: (pick) => { ... } });
 */
export function createInspector(app, container) {
    const actions = [];
    const close = () => { container.hidden = true; app.picker.highlight(null); };

    const show = (pick) => {
        if (pick.kind === 'sky') { close(); return; }
        const at = pick.position;
        const rows = [['Type', pick.kind], ['Layer', pick.layer?.name]];
        if (at) { rows.push(['Position', `${formatDegrees(at.lat, 'N', 'S')}, ${formatDegrees(at.lon, 'E', 'W')}`], ['Height', formatMetres(at.height)]); }
        for (const [name, value] of Object.entries(pick.properties)) { rows.push([name, toText(value)]); }

        container.replaceChildren(
            el('header', {}, el('h2', {}, pick.name), el('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '×')),
            el('dl', {}, ...rows.filter(([, v]) => v !== undefined && v !== '').flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
            el('div', { class: 'row' }, ...actions.filter((a) => !a.when || a.when(pick)).map((a) => el('button', { onclick: () => a.run(pick) }, a.label)))
        );
        container.hidden = false;
    };
    app.events.on('pick', show);
    app.events.on('layers', ({ change }) => { if (change === 'removed') { close(); } });

    const inspector = { show, close, addAction: (action) => actions.push(action) };
    inspector.addAction({ label: 'Fly here', when: (p) => p.position, run: ({ position: p }) => app.camera.flyTo({ lon: p.lon, lat: p.lat, height: p.height, range: 250 }) });
    inspector.addAction({
        label: 'Copy position', when: (p) => p.position,
        run: async ({ position: p }) => {
            try { await navigator.clipboard.writeText(`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}, ${p.height.toFixed(1)}`); app.events.emit('message', { text: 'Position copied' }); }
            catch { app.events.emit('message', { text: 'The browser did not allow copying', error: true }); }
        }
    });
    return inspector;
}

function toText(value) {
    if (value === undefined || value === null) { return ''; }
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}
