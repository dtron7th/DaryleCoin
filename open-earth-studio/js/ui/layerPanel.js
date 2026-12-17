import { el } from './dom.js';
import { keys } from '../core/keys.js';
import { setSunlight, setTimeline } from '../core/viewer.js';

/** The panel on the left: layer list, "Add layer" form, key box, view switches and tools. */
export function createLayerPanel(app, container) {
    const list = el('ul', { class: 'layer-list' });
    const tools = el('div', { class: 'row' });
    const keyBox = createKeyBox(app);

    const sun = el('input', { type: 'checkbox', onchange: () => setSunlight(app.viewer, sun.checked) });
    const time = el('input', { type: 'checkbox', onchange: () => setTimeline(app.viewer, time.checked) });

    container.append(
        el('h2', {}, 'Layers'), list, keyBox.node, createAddForm(app),
        el('h2', {}, 'View'), el('label', { class: 'check' }, sun, 'Sunlight and shadows'), el('label', { class: 'check' }, time, 'Clock and timeline'),
        el('h2', {}, 'Tools'), tools
    );

    const drawList = () => {
        list.replaceChildren(...app.layers.list.map((layer) => {
            const box = el('input', { type: 'checkbox', checked: layer.visible, onchange: (e) => app.layers.setVisible(layer.id, e.target.checked) });
            return el('li', { class: layer.status, title: layer.error || undefined },
                el('label', { class: 'check' }, box, el('span', {}, layer.name)),
                layer.status === 'loading' ? el('small', {}, 'loading') : null,
                layer.handle?.flyTo ? el('button', { class: 'icon', 'aria-label': `Fly to ${layer.name}`, title: 'Fly to', onclick: () => app.layers.flyTo(layer.id) }, '⌖') : null,
                layer.remember ? el('button', { class: 'icon', 'aria-label': `Remove ${layer.name}`, title: 'Remove', onclick: () => app.layers.remove(layer.id) }, '×') : null,
                layer.status === 'error' ? el('p', { class: 'error' }, layer.error) : null);
        }));
        keyBox.update();
    };
    const drawTools = () => tools.replaceChildren(...app.tools.list.map((t) => el('button', { class: app.tools.active === t ? 'on' : '', 'aria-pressed': String(app.tools.active === t), onclick: () => app.tools.toggle(t.id) }, t.label)));

    app.events.on('layers', ({ layer, change }) => {
        drawList();
        // a file with moving objects is no use without the clock
        if (layer.type === 'czml' && layer.visible && change === 'ready' && !time.checked) { time.checked = true; setTimeline(app.viewer, true); }
    });
    app.events.on('tool', drawTools);
    drawList(); drawTools();
}

/** The form builds itself from the "fields" of the chosen layer type. */
function createAddForm(app) {
    const types = app.layers.types.filter((t) => t.label);
    const choice = el('select', { 'aria-label': 'Kind of layer' }, ...types.map((t) => el('option', { value: t.type }, t.label)));
    const name = el('input', { type: 'text', placeholder: 'My layer' });
    const area = el('div', { class: 'fields' });
    let readers = {};

    const build = () => {
        readers = {};
        const view = app.picker ? app.camera.target : {};
        area.replaceChildren(...types.find((t) => t.type === choice.value).fields.map((f) => {
            const made = createField(f, view);
            readers[f.name] = made.read;
            return el('label', {}, f.label, ...made.nodes);
        }));
    };
    choice.addEventListener('change', build);

    const form = el('form', { onsubmit: async (event) => {
        event.preventDefault();
        const options = Object.fromEntries(Object.entries(readers).map(([k, read]) => [k, read()]));
        if ('url' in options && !options.url) { app.events.emit('message', { text: 'Enter a URL or choose a file', error: true }); return; }
        const layer = await app.layers.add({ type: choice.value, name: name.value.trim(), options, remember: true });
        if (layer.status === 'ready') { name.value = ''; build(); app.layers.flyTo(layer.id); }
        else if (layer.status === 'error') { app.events.emit('message', { text: `${layer.name}: ${layer.error}`, error: true }); }
    } }, choice, el('label', {}, 'Name', name), area, el('button', { type: 'submit' }, 'Add layer'));

    return el('details', { ontoggle: (e) => { if (e.target.open) { build(); } } }, el('summary', {}, 'Add layer'), form);
}

function createField(field, view) {
    if (field.kind === 'select') {
        const node = el('select', {}, ...Object.entries(field.choices).map(([value, text]) => el('option', { value }, text)));
        node.value = field.value;
        return { nodes: [node], read: () => node.value };
    }
    if (field.kind === 'number') {
        const start = field.fromView ? view[field.fromView]?.toFixed(6) : field.value;
        const node = el('input', { type: 'number', step: 'any', value: start, required: Boolean(field.required) });
        return { nodes: [node], read: () => Number(node.value) };
    }
    const text = el('input', { type: 'text', placeholder: field.placeholder, required: Boolean(field.required) && field.kind === 'text' });
    if (field.kind === 'text') { return { nodes: [text], read: () => text.value.trim() }; }
    const file = el('input', { type: 'file', accept: field.accept });
    return { nodes: [text, file], read: () => file.files[0] ?? text.value.trim() };
}

/** Asks for a key only while one is missing or does not work. */
function createKeyBox(app) {
    const input = el('input', { type: 'password', placeholder: 'Cesium ion token or Google Maps key', autocomplete: 'off', 'aria-label': 'Token or key' });
    const node = el('form', { class: 'key', onsubmit: async (event) => {
        event.preventDefault();
        const key = input.value.trim();
        if (!key) { return; }
        input.value = '';
        if (!keys.save(key)) { app.events.emit('message', { text: 'This browser does not allow saving the key', error: true }); return; }
        for (const layer of app.layers.list.filter((l) => l.type === 'google3d')) { await app.layers.reload(layer.id); }
    } }, el('p', {}, 'Google 3D needs a key. It is kept in this browser only.'), input, el('button', { type: 'submit' }, 'Use key'));
    return { node, update: () => { node.hidden = !app.layers.list.some((l) => l.type === 'google3d' && l.status === 'error'); } };
}
