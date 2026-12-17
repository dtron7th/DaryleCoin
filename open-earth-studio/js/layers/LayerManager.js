/**
 * Adds, shows, hides and removes layers. It knows nothing about the kinds of data:
 * each kind is a "layer type" in layers/types/ with this shape:
 *
 *   {
 *     type: 'geojson',                        // unique name
 *     label: 'GeoJSON',                       // shown in the "Add layer" list (leave out to hide it there)
 *     fields: [{ name, label, kind, ... }],   // the form in the panel builds itself from this
 *     async create(app, options, layer) {     // load it and return a handle:
 *         return { setVisible(on), destroy(), flyTo?(), owns?(raw), getHeight?(cartographic), object };
 *     }
 *   }
 */
const STORE = 'open-earth-studio.layers';

export class LayerManager {
    #app;
    #types = new Map();
    #count = 0;
    #restored = false;
    list = [];

    constructor(app) { this.#app = app; }

    // ---- types ----
    registerType(type) { this.#types.set(type.type, type); }
    get types() { return [...this.#types.values()]; }

    // ---- layers ----
    get(id) { return this.list.find((l) => l.id === id); }
    isShowing(type) { return this.list.some((l) => l.type === type && l.visible && l.status === 'ready'); }

    /**
     * @param {{ type: string, name?: string, id?: string, visible?: boolean, options?: object, remember?: boolean }} definition
     * @returns {Promise<object>} the layer. Check layer.status: 'ready', 'waiting' (loads when first shown) or 'error'.
     */
    async add({ type, name, id, visible = true, options = {}, remember = false }) {
        const kind = this.#types.get(type);
        if (!kind) { throw new Error(`Unknown layer type "${type}"`); }
        const layer = { id: id ?? `${type}-${Date.now().toString(36)}-${++this.#count}`, type, name: name || kind.label || type, visible, options, remember, status: 'waiting', error: '', handle: null };
        this.list.push(layer);
        this.#changed(layer, 'added');
        if (visible) { await this.#load(layer); }
        this.#save();
        return layer;
    }

    /** Layers that start hidden are only downloaded the first time they are shown. */
    async setVisible(id, visible) {
        const layer = this.get(id);
        if (!layer) { return; }
        layer.visible = visible;
        if (layer.handle) { layer.handle.setVisible(visible); }
        else if (visible && layer.status !== 'loading') { await this.#load(layer); }
        this.#changed(layer, 'visible');
        this.#save();
    }

    remove(id) {
        const layer = this.get(id);
        if (!layer) { return; }
        this.list.splice(this.list.indexOf(layer), 1);
        layer.removed = true; // if it is still loading, #load cleans up
        layer.handle?.destroy();
        layer.handle = null;
        this.#changed(layer, 'removed');
        this.#save();
    }

    /** Throws the layer away and loads it again, for example after a key was entered. */
    async reload(id) {
        const layer = this.get(id);
        if (!layer || layer.status === 'loading') { return; }
        layer.handle?.destroy();
        layer.handle = null;
        layer.status = 'waiting';
        if (layer.visible) { await this.#load(layer); } else { this.#changed(layer, 'reloaded'); }
    }

    async flyTo(id) {
        const layer = this.get(id);
        if (layer && !layer.visible) { await this.setVisible(id, true); }
        await layer?.handle?.flyTo?.();
    }

    /** Which layer does a picked Cesium object belong to? */
    ownerOf(raw) { return raw ? this.list.find((l) => l.handle?.owns?.(raw)) ?? null : null; }

    /** Layers the user added in an earlier visit. */
    async restore() {
        const saved = this.#readSaved();
        this.#restored = true;
        // put them all in the list first, so a save in between cannot lose any
        await Promise.all(saved.map((layer) => this.add({ ...layer, remember: true })));
    }

    async #load(layer) {
        layer.status = 'loading'; layer.error = '';
        this.#changed(layer, 'loading');
        try {
            const handle = await this.#types.get(layer.type).create(this.#app, layer.options, layer);
            if (layer.removed) { handle.destroy(); return; }
            layer.handle = handle;
            layer.status = 'ready';
            handle.setVisible(layer.visible); // it may have been switched off while loading
        } catch (error) {
            layer.status = 'error';
            layer.error = explain(error);
            console.warn(`Layer "${layer.name}" did not load`, error);
        }
        this.#changed(layer, layer.status);
    }

    #changed(layer, change) {
        this.#app.events.emit('layers', { layer, change });
        this.#app.viewer.scene.requestRender();
    }

    #save() {
        // before restore() the list is not complete yet, and saving it would wipe the remembered layers
        if (!this.#app.config.rememberLayers || !this.#restored) { return; }
        // a file picked from disk only exists until the page closes, so it cannot be remembered
        const keep = this.list.filter((l) => l.remember && !Object.values(l.options).some((v) => v instanceof Blob));
        const data = keep.map(({ id, type, name, visible, options }) => ({ id, type, name, visible, options }));
        try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { /* storage is switched off */ }
    }

    #readSaved() {
        if (!this.#app.config.rememberLayers) { return []; }
        try { return JSON.parse(localStorage.getItem(STORE) ?? '[]').filter((l) => this.#types.has(l.type)); } catch { return []; }
    }
}

/** Cesium's network errors have a status code but no readable message. */
function explain(error) {
    const code = error?.statusCode;
    if (code === 401 || code === 403) { return `Access refused (${code}). Check the key or token.`; }
    if (code === 404) { return 'Not found (404). Check the address or asset ID.'; }
    if (code) { return `The server answered with error ${code}`; }
    if (error instanceof Error) { return error.message; }
    return 'Could not be downloaded. Check the address, and that the server allows other sites (CORS).';
}
