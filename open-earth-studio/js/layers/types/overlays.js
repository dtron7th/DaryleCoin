import * as Cesium from 'cesium';
import { toUrl } from './files.js';

/** GeoJSON, KML / KMZ and CZML all become a Cesium DataSource, so they share one recipe. */
function overlay({ type, label, accept, placeholder, load }) {
    return {
        type, label,
        fields: [{ name: 'url', label: 'URL or file', kind: 'urlOrFile', accept, required: true, placeholder }],

        async create(app, options) {
            const { viewer } = app;
            const source = await load(options.url, viewer);
            await viewer.dataSources.add(source);
            return {
                object: source,
                setVisible(on) { source.show = on; viewer.scene.requestRender(); },
                flyTo: () => viewer.flyTo(source),
                owns: (raw) => raw.id instanceof Cesium.Entity && source.entities.contains(raw.id),
                destroy() { viewer.dataSources.remove(source, true); }
            };
        }
    };
}

/** Draws pins on top of buildings instead of half inside them. */
function keepPinsVisible(source) {
    for (const { billboard, label } of source.entities.values) {
        if (billboard) { billboard.disableDepthTestDistance = Number.POSITIVE_INFINITY; }
        if (label) { label.disableDepthTestDistance = Number.POSITIVE_INFINITY; }
    }
}

/** Loads through a temporary URL when the source is a file from disk. */
async function viaUrl(source, load) {
    const file = toUrl(source);
    try { return await load(file.url); } finally { file.release(); }
}

export const geojson = overlay({
    type: 'geojson', label: 'GeoJSON', accept: '.geojson,.json', placeholder: 'data/points.geojson',
    async load(source) {
        const data = await viaUrl(source, (url) => Cesium.GeoJsonDataSource.load(url, {
            clampToGround: true,
            stroke: Cesium.Color.fromCssColorString('#4ac7ff'), strokeWidth: 3,
            fill: Cesium.Color.fromCssColorString('#4ac7ff').withAlpha(0.3),
            markerColor: Cesium.Color.fromCssColorString('#ff7a45')
        }));
        keepPinsVisible(data);
        return data;
    }
});

export const kml = overlay({
    type: 'kml', label: 'KML / KMZ', accept: '.kml,.kmz', placeholder: 'data/area.kml',
    // KML reads a file directly, which is also how it recognises zipped KMZ
    async load(source, viewer) {
        const data = await Cesium.KmlDataSource.load(source, { camera: viewer.camera, canvas: viewer.canvas, clampToGround: true });
        keepPinsVisible(data);
        return data;
    }
});

export const czml = overlay({
    type: 'czml', label: 'CZML (moving objects)', accept: '.czml,.json', placeholder: 'data/track.czml',
    // the viewer's clock and timeline follow the times in the file
    load: (source) => viaUrl(source, (url) => Cesium.CzmlDataSource.load(url))
});
