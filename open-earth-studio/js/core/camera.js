import * as Cesium from 'cesium';

/** Camera helpers in degrees and metres, plus the "camera" event the HUD listens to. */
export class CameraControl {
    #app;
    #last = '';
    #lastTime = 0;

    constructor(app) {
        this.#app = app;
        // postRender runs after every drawn frame; only report real changes, at most 10 times a second
        app.viewer.scene.postRender.addEventListener(() => this.#report());
        app.viewer.camera.moveEnd.addEventListener(() => this.#report(true));
    }

    get state() {
        const { camera } = this.#app.viewer;
        const at = camera.positionCartographic;
        const deg = Cesium.Math.toDegrees;
        const ground = this.groundHeight(at);
        return {
            lon: deg(at.longitude), lat: deg(at.latitude), altitude: at.height,
            aboveGround: ground === undefined ? undefined : at.height - ground,
            heading: deg(camera.heading) % 360, pitch: deg(camera.pitch)
        };
    }

    /** Height of the visible surface (3D Tiles or globe) under a Cartographic position, if it is loaded. */
    groundHeight(cartographic) {
        for (const layer of this.#app.layers?.list ?? []) {
            const height = layer.visible ? layer.handle?.getHeight?.(cartographic) : undefined;
            if (height !== undefined) { return height; }
        }
        return undefined;
    }

    /** Fly so that lon/lat/height ends up in the middle of the screen. */
    flyTo({ lon, lat, height = 0, range = 900, heading = 0, pitch = -35, duration = 3 }) {
        const target = new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(lon, lat, height), 1);
        return this.flyToSphere(target, { range, heading, pitch, duration });
    }

    flyToRectangle(rectangle, { pitch = -45, duration = 3 } = {}) {
        const sphere = Cesium.BoundingSphere.fromRectangle3D(rectangle);
        return this.flyToSphere(sphere, { range: Math.max(700, sphere.radius * 2.2), pitch, duration });
    }

    flyToSphere(sphere, { range = 0, heading = 0, pitch = -35, duration = 3 } = {}) {
        const rad = Cesium.Math.toRadians;
        return new Promise((done) => {
            this.#app.viewer.camera.flyToBoundingSphere(sphere, {
                duration, complete: () => done(true), cancel: () => done(false),
                offset: new Cesium.HeadingPitchRange(rad(heading), rad(pitch), range)
            });
        });
    }

    /** The point in the middle of the screen, in degrees. Handy as a default position for new things. */
    get target() {
        const { scene, canvas } = this.#app.viewer;
        const middle = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
        const hit = this.#app.picker.positionAt(middle) ?? scene.camera.positionWC;
        const at = Cesium.Cartographic.fromCartesian(hit);
        return { lon: Cesium.Math.toDegrees(at.longitude), lat: Cesium.Math.toDegrees(at.latitude), height: at.height };
    }

    #report(force = false) {
        const now = performance.now();
        if (!force && now - this.#lastTime < 100) { return; }
        this.#lastTime = now;
        const state = this.state;
        const key = Object.values(state).map((v) => v?.toFixed(6)).join();
        if (key === this.#last) { return; }
        this.#last = key;
        this.#app.events.emit('camera', state);
    }
}
