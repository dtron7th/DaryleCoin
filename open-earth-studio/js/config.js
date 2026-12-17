/**
 * Everything you are likely to change lives here.
 *
 * KEYS: this file is public once it is on GitHub. Only put a Google key here if it is
 * restricted to your own website addresses and has a daily quota. For testing, leave both
 * empty and paste the key into the Layers panel: it is then kept in your browser only.
 */
export const config = {
    keys: {
        google: '', // Google Maps Platform key: Map Tiles API + Geocoding API
        ion: ''     // Cesium ion access token: Google 3D Tiles, your ion assets, world terrain
    },

    // First view. range = metres from the camera to the point it looks at.
    start: { lon: -75.1635, lat: 39.9526, range: 1400, heading: 0, pitch: -35 },

    // Layers created at start-up. Every entry is the same object you can pass to app.layers.add().
    layers: [
        { id: 'satellite', type: 'satellite', name: 'Satellite globe', visible: true },
        { id: 'google-3d', type: 'google3d', name: 'Google Photorealistic 3D', visible: true },

        // Samples, switched off. Delete them when you have your own data.
        { id: 'sample-glb', type: 'model', name: 'Sample building (.glb)', visible: false,
          options: { url: 'samples/building.glb', lon: -75.1652, lat: 39.9546, height: 0, heightMode: 'ground', heading: 10, scale: 1 } },
        { id: 'sample-geojson', type: 'geojson', name: 'Sample landmarks (GeoJSON)', visible: false, options: { url: 'samples/landmarks.geojson' } },
        { id: 'sample-kml', type: 'kml', name: 'Sample area (KML)', visible: false, options: { url: 'samples/area.kml' } },
        { id: 'sample-czml', type: 'czml', name: 'Sample drone flight (CZML)', visible: false, options: { url: 'samples/drone.czml' } }

        // { type: 'tileset', name: 'My scan', options: { source: '123456' } },                  // ion asset ID
        // { type: 'tileset', name: 'My scan', options: { source: 'data/scan/tileset.json' } }   // or a URL
    ],

    // Layers added in the panel are remembered in this browser (files picked from disk are not)
    rememberLayers: true
};
