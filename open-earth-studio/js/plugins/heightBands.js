import * as Cesium from 'cesium';

/**
 * Example of a SHADER: adds an inspector button that paints your own scan or model with height bands.
 * Cesium.CustomShader works on any Cesium3DTileset or Model: set object.customShader, or undefined to remove it.
 */
export const heightBands = {
    id: 'height-bands',
    setup(app) {
        const isOwn = (pick) => ['tileset', 'model'].includes(pick.layer?.type);

        app.inspector.addAction({
            label: 'Height bands on / off',
            when: isOwn, // left off Google's tiles on purpose
            run(pick) {
                const object = pick.layer.handle.object;
                object.customShader = object.customShader ? undefined : createShader(pick.position.cartesian);
                app.viewer.scene.requestRender();
            }
        });
    }
};

function createShader(origin) {
    const { UniformType, Cartesian3 } = Cesium;
    return new Cesium.CustomShader({
        uniforms: {
            u_origin: { type: UniformType.VEC3, value: Cartesian3.clone(origin) },
            u_up: { type: UniformType.VEC3, value: Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(origin) },
            u_band: { type: UniformType.FLOAT, value: 5.0 } // metres. Change it live: shader.setUniform('u_band', 10)
        },
        fragmentShaderText: `
            void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                float height = dot(fsInput.attributes.positionWC - u_origin, u_up);
                float t = fract(height / (u_band * 8.0));
                vec3 tint = 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
                float line = smoothstep(0.92, 1.0, fract(height / u_band));
                material.diffuse = mix(mix(material.diffuse, tint, 0.45), vec3(0.05), line);
            }`
    });
}
