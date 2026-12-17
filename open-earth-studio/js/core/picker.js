import * as Cesium from 'cesium';

/**
 * Click-to-inspect. Turns whatever Cesium's scene.pick() returns into one simple, predictable object:
 *
 *   {
 *     kind:       'feature' | 'tileset' | 'model' | 'entity' | 'ground' | 'sky' | 'other'
 *     name:       text to show
 *     layer:      the layer it belongs to (from LayerManager), or null
 *     position:   { lon, lat, height, cartesian } or null
 *     properties: plain object with the attributes found on it
 *     raw:        the untouched Cesium object, for anything advanced
 *   }
 *
 * The active tool sees the pick first and can keep it (see core/tools.js); otherwise "pick" is emitted.
 */
export class Picker {
    #app;
    #handler;
    #moveWaiting = false;
    #marked = null;

    /** Set to true to also get "hover" events while the mouse moves. Off by default: each one costs an extra draw. */
    hover = false;

    constructor(app) {
        this.#app = app;
        const { ScreenSpaceEventHandler, ScreenSpaceEventType } = Cesium;
        this.#handler = new ScreenSpaceEventHandler(app.viewer.canvas);
        this.#handler.setInputAction((e) => this.#click(e.position), ScreenSpaceEventType.LEFT_CLICK);
        this.#handler.setInputAction((e) => this.#move(e.endPosition), ScreenSpaceEventType.MOUSE_MOVE);
    }

    /** World position under a pixel: 3D Tiles and models first, then the globe. */
    positionAt(pixel) {
        const { scene, camera } = this.#app.viewer;
        if (scene.pickPositionSupported) {
            const hit = scene.pickPosition(pixel);
            const height = hit && Cesium.Cartographic.fromCartesian(hit)?.height;
            if (Number.isFinite(height) && height > -1000 && height < 60000) { return hit; }
        }
        const ray = camera.getPickRay(pixel);
        return scene.globe.show && ray ? scene.globe.pick(ray, scene) : undefined;
    }

    /** Looks at one pixel and describes what is there. */
    inspect(pixel) {
        const raw = this.#app.viewer.scene.pick(pixel);
        const cartesian = this.positionAt(pixel);
        return { ...this.#describe(raw, cartesian), layer: this.#app.layers.ownerOf(raw), position: toPosition(cartesian), raw };
    }

    /** Colours a picked 3D Tiles feature. Pass null to remove it. */
    highlight(pick) {
        if (this.#marked) {
            // the tile may have been unloaded since
            try { this.#marked.feature.color = this.#marked.color; } catch { /* nothing to restore */ }
            this.#marked = null;
        }
        if (pick?.kind === 'feature') {
            const feature = pick.raw;
            this.#marked = { feature, color: Cesium.Color.clone(feature.color) };
            feature.color = Cesium.Color.fromCssColorString('#ffd54a');
        }
        this.#app.viewer.scene.requestRender();
    }

    destroy() { this.#handler.destroy(); }

    #click(pixel) {
        const pick = this.inspect(pixel);
        if (this.#app.tools.handlePick(pick)) { return; }
        this.highlight(pick);
        this.#app.events.emit('pick', pick);
    }

    #move(pixel) {
        if (!this.hover || this.#moveWaiting) { return; }
        this.#moveWaiting = true; // at most once per frame
        const at = Cesium.Cartesian2.clone(pixel);
        requestAnimationFrame(() => {
            this.#moveWaiting = false;
            if (this.hover) { this.#app.events.emit('hover', this.inspect(at)); }
        });
    }

    #describe(raw, cartesian) {
        if (!raw) { return cartesian ? { kind: 'ground', name: 'Ground', properties: {} } : { kind: 'sky', name: 'Nothing here', properties: {} }; }

        // one building or part inside a 3D Tileset that carries its own attributes
        if (raw instanceof Cesium.Cesium3DTileFeature) {
            const properties = Object.fromEntries(raw.getPropertyIds().map((id) => [id, raw.getProperty(id)]));
            return { kind: 'feature', name: String(properties.name ?? properties.Name ?? properties.id ?? '3D Tiles feature'), properties };
        }
        // a pin, line, area or moving object from GeoJSON, KML, CZML or viewer.entities
        if (raw.id instanceof Cesium.Entity) {
            const entity = raw.id, time = this.#app.viewer.clock.currentTime;
            const properties = { ...(entity.properties?.getValue(time) ?? {}) };
            const text = entity.description?.getValue(time);
            if (text && !Object.keys(properties).length) { properties.description = plainText(text); }
            return { kind: 'entity', name: entity.name ?? entity.id, properties };
        }
        // a .glb model added by layers/types/model.js
        if (raw.primitive instanceof Cesium.Model) {
            return { kind: 'model', name: raw.id?.name ?? 'Model', properties: { part: raw.detail?.node?.node?.name, ...(raw.id?.properties ?? {}) } };
        }
        // a scan without separate features, such as Google's 3D Tiles
        if (raw.primitive instanceof Cesium.Cesium3DTileset) {
            return { kind: 'tileset', name: '3D Tiles mesh', properties: {} };
        }
        return { kind: 'other', name: raw.primitive?.constructor?.name ?? 'Object', properties: {} };
    }
}

function toPosition(cartesian) {
    const at = cartesian && Cesium.Cartographic.fromCartesian(cartesian);
    return at ? { lon: Cesium.Math.toDegrees(at.longitude), lat: Cesium.Math.toDegrees(at.latitude), height: at.height, cartesian } : null;
}

/** KML descriptions are HTML from a file: keep only the words. */
function plainText(html) { return new DOMParser().parseFromString(html, 'text/html').body.textContent.trim(); }
