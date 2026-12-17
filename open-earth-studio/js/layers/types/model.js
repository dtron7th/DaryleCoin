import * as Cesium from 'cesium';
import { toUrl } from './files.js';

/** One .glb / .gltf model (Blender, CAD, a scan) at a place on Earth. In Blender, export with "+Y Up" on and 1 unit = 1 metre. */
export const model = {
    type: 'model',
    label: '3D model (.glb)',
    fields: [
        { name: 'url', label: 'Model URL or file', kind: 'urlOrFile', accept: '.glb,.gltf', required: true, placeholder: 'models/building.glb' },
        { name: 'lat', label: 'Latitude', kind: 'number', required: true, fromView: 'lat' },
        { name: 'lon', label: 'Longitude', kind: 'number', required: true, fromView: 'lon' },
        { name: 'height', label: 'Height (m)', kind: 'number', value: 0 },
        { name: 'heightMode', label: 'Height is measured from', kind: 'select', value: 'ground', choices: { ground: 'the ground', absolute: 'the WGS84 ellipsoid' } },
        { name: 'heading', label: 'Turn (degrees)', kind: 'number', value: 0 },
        { name: 'scale', label: 'Scale', kind: 'number', value: 1 }
    ],

    async create(app, options, layer) {
        const { lon, lat, height = 0, heightMode = 'ground', heading = 0, scale = 1 } = options;
        const { scene } = app.viewer;
        const file = toUrl(options.url);
        const position = Cesium.Cartesian3.fromDegrees(lon, lat, height);
        const turn = new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(heading), 0, 0);
        let object;
        try {
            object = await Cesium.Model.fromGltfAsync({
                url: file.url, scale, scene,
                modelMatrix: Cesium.Transforms.headingPitchRollToFixedFrame(position, turn),
                // "ground" follows whatever surface is showing: Google's 3D Tiles or the globe
                heightReference: heightMode === 'ground' ? Cesium.HeightReference.RELATIVE_TO_GROUND : Cesium.HeightReference.NONE,
                id: { name: layer.name, properties: { lat, lon, height, heightMode, heading, scale } } // returned when it is clicked
            });
        } catch (error) { file.release(); throw error; }
        scene.primitives.add(object);

        return {
            object,
            setVisible(on) { object.show = on; scene.requestRender(); },
            flyTo() {
                const at = Cesium.Cartographic.fromDegrees(lon, lat);
                const ground = heightMode === 'ground' ? app.camera.groundHeight(at) ?? 0 : 0;
                const size = object.ready ? object.boundingSphere.radius : 50;
                return app.camera.flyTo({ lon, lat, height: ground + height + size * 0.5, range: Math.max(40, size * 4), pitch: -25 });
            },
            owns: (raw) => raw.primitive === object,
            destroy() { scene.primitives.remove(object); file.release(); }
        };
    }
};
