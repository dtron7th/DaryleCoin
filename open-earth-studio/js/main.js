import { config } from './config.js';
import { Events } from './core/events.js';
import { keys } from './core/keys.js';
import { createViewer } from './core/viewer.js';
import { CameraControl } from './core/camera.js';
import { Picker } from './core/picker.js';
import { ToolManager } from './core/tools.js';
import { LayerManager } from './layers/LayerManager.js';
import { layerTypes } from './layers/types/index.js';
import { createSearchBar } from './ui/searchBar.js';
import { createHud } from './ui/hud.js';
import { createInspector } from './ui/inspector.js';
import { createLayerPanel } from './ui/layerPanel.js';
import { createToasts } from './ui/toasts.js';
import { plugins } from './plugins/index.js';

const $ = (selector) => document.querySelector(selector);

async function start() {
    keys.apply();

    // One object that everything shares. Order matters: later parts use earlier ones.
    const app = { config, events: new Events() };
    app.viewer = createViewer($('#earth'));
    app.layers = new LayerManager(app);
    app.camera = new CameraControl(app);
    app.tools = new ToolManager(app);
    app.picker = new Picker(app);
    layerTypes.forEach((type) => app.layers.registerType(type));

    createToasts(app, $('#toasts'));
    createSearchBar(app, $('#search'));
    app.hud = createHud(app, $('#hud'));
    app.inspector = createInspector(app, $('#inspector'));
    createLayerPanel(app, $('#layers'));

    for (const plugin of plugins) {
        try { plugin.setup(app); } catch (error) { console.error(`Plugin "${plugin.id}" failed`, error); }
    }

    window.app = app; // try things in the browser console: app.layers.list, app.camera.state ...

    app.camera.flyTo({ ...config.start, duration: 0 });
    // add in order, so the list in the panel matches config.js
    for (const layer of config.layers) { await app.layers.add(layer); }
    await app.layers.restore();
}

start().catch((error) => {
    console.error(error);
    $('#toasts').textContent = 'The 3D view could not start. Check that WebGL is on and the internet connection works.';
});
