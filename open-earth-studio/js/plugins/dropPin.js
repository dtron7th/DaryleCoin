import * as Cesium from 'cesium';

/** Example of a TOOL: while it is on, each click drops a numbered pin. Switch it off to inspect again. */
export const dropPin = {
    id: 'drop-pin',
    setup(app) {
        const pins = new Cesium.CustomDataSource('Pins');
        app.viewer.dataSources.add(pins);

        app.tools.register({
            id: 'drop-pin', label: 'Drop pin', hint: 'Click anywhere to drop a pin',
            onPick({ position }) {
                if (!position) { return; }
                const n = pins.entities.values.length + 1;
                pins.entities.add({
                    name: `Pin ${n}`, position: position.cartesian,
                    point: { pixelSize: 12, color: Cesium.Color.fromCssColorString('#ff7a45'), outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
                    label: { text: String(n), font: '14px sans-serif', pixelOffset: new Cesium.Cartesian2(0, -20), disableDepthTestDistance: Number.POSITIVE_INFINITY }
                });
                app.viewer.scene.requestRender();
            }
        });
    }
};
