import * as Cesium from 'cesium';

/** Your own scans: photogrammetry, reality meshes, point clouds or splats, from Cesium ion or any web address. */
export const tileset = {
    type: 'tileset',
    label: '3D Tileset',
    fields: [
        { name: 'source', label: 'Cesium ion asset ID, or tileset.json URL', kind: 'text', required: true, placeholder: '123456 or data/scan/tileset.json' },
        { name: 'heightOffset', label: 'Move up / down (m)', kind: 'number', value: 0 }
    ],

    async create(app, { source, heightOffset = 0 }) {
        const text = String(source).trim();
        const options = { enableCollision: true };
        const tiles = /^\d+$/.test(text)
            ? await Cesium.Cesium3DTileset.fromIonAssetId(Number(text), options)
            : await Cesium.Cesium3DTileset.fromUrl(text, options);
        if (heightOffset) { raise(tiles, heightOffset); }
        return tilesetHandle(app, tiles);
    }
};

/** Shared by every layer that is a Cesium3DTileset. */
export function tilesetHandle(app, tiles) {
    const { scene } = app.viewer;
    scene.primitives.add(tiles);
    return {
        object: tiles,
        setVisible(on) { tiles.show = on; scene.requestRender(); },
        flyTo: () => app.camera.flyToSphere(tiles.boundingSphere, { range: tiles.boundingSphere.radius * 2 }),
        owns: (raw) => raw.primitive === tiles || raw.tileset === tiles,
        getHeight: (at) => (tiles.show ? tiles.getHeight(at, scene) : undefined),
        destroy() { scene.primitives.remove(tiles); } // also frees its memory
    };
}

/** Moves a tileset straight up or down, for scans saved with a different height zero. */
function raise(tiles, metres) {
    const centre = tiles.boundingSphere.center;
    const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(centre);
    const shift = Cesium.Cartesian3.multiplyByScalar(up, metres, new Cesium.Cartesian3());
    tiles.modelMatrix = Cesium.Matrix4.multiply(Cesium.Matrix4.fromTranslation(shift), tiles.modelMatrix, new Cesium.Matrix4());
}
