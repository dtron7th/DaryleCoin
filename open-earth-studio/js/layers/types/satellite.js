import * as Cesium from 'cesium';
import { keys } from '../../core/keys.js';

/** The ordinary globe with satellite photos. It steps aside by itself while Google's 3D Tiles are showing. */
export const satellite = {
    type: 'satellite',

    async create(app) {
        const { scene } = app.viewer;
        const imagery = scene.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            maximumLevel: 19,
            credit: new Cesium.Credit('Imagery: Esri, Maxar, Earthstar Geographics')
        }));
        // real hills need a Cesium ion token; without one the globe is smooth
        if (keys.ion) { scene.setTerrain(Cesium.Terrain.fromWorldTerrain()); }

        let wanted = true;
        const update = () => { scene.globe.show = wanted && !app.layers.isShowing('google3d'); scene.requestRender(); };
        const stop = app.events.on('layers', update);

        return {
            object: imagery,
            setVisible(on) { wanted = on; update(); },
            getHeight: (at) => (scene.globe.show ? scene.globe.getHeight(at) : undefined),
            destroy() { stop(); scene.globe.show = false; scene.imageryLayers.remove(imagery); }
        };
    }
};
