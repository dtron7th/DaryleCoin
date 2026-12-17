# Open Earth Studio

A Google Earth style viewer built on CesiumJS 1.148. No build step: open it through any web server (VS Code Live Server works).

    http://127.0.0.1:5500/open-earth-studio/

It also works in Vite or webpack: run `npm install cesium@1.148.1` and remove the import map from `index.html`.

## Keys

Google Photorealistic 3D needs a Cesium ion token (free, non-commercial) or a Google Maps key with the Map Tiles API and Geocoding API.

- **Testing:** paste it in the Layers panel. It stays in your browser and is shared with Open Earth on the same address.
- **Public site:** put a Google key in `js/config.js`. Restrict it to your website addresses and set a daily quota first, because the file is public.

## Where things are

| Folder | What it does |
|---|---|
| `js/config.js` | Keys, first view, layers at start-up |
| `js/core/` | Viewer, camera, picking, tools, events |
| `js/layers/` | Layer manager, and one file per layer type in `types/` |
| `js/ui/` | Search bar, camera read-out, layer panel, inspector |
| `js/plugins/` | Your features. Three small examples: a tool, a shader, telemetry |

## Add a feature

Make `js/plugins/myFeature.js` and add it to the list in `js/plugins/index.js`:

```js
export const myFeature = {
    id: 'my-feature',
    setup(app) {
        // react to every click
        app.events.on('pick', (pick) => console.log(pick.kind, pick.name, pick.position, pick.properties));

        // a button in the inspector, only for things that have attributes
        app.inspector.addAction({ label: 'My action', when: (pick) => pick.kind === 'feature', run: (pick) => { /* ... */ } });

        // a tool that takes over clicks while it is on
        app.tools.register({ id: 'my-tool', label: 'My tool', onPick(pick) { /* ... */ } });

        // an extra value in the camera read-out
        const setSpeed = app.hud.addField('Speed');
        setSpeed('12 m/s');
    }
};
```

After changing anything in the scene yourself, call `app.viewer.scene.requestRender()`. Frames are only drawn when something changes.

## Add layers from code or the console

```js
await app.layers.add({ type: 'tileset', name: 'My scan', options: { source: '123456' } });
await app.layers.add({ type: 'model', name: 'House', options: { url: 'models/house.glb', lon: -77.0038, lat: 41.2427, height: 0, heightMode: 'ground', heading: 0, scale: 1 } });
await app.layers.add({ type: 'geojson', name: 'Points', options: { url: 'data/points.geojson' } });
```

A new kind of data is one more file in `js/layers/types/`. The "Add layer" form builds itself from its `fields` list.

## Heights

Altitudes are above the WGS84 ellipsoid, the zero GPS uses. That is not sea level: around Pennsylvania, sea level is roughly 33 m below it. For models, "the ground" avoids the problem.
