import * as Cesium from 'cesium';
import { config } from '../config.js';

/**
 * Creates the Cesium Viewer.
 *
 * The globe is created (not `globe: false`) and simply hidden while Google's 3D Tiles are showing.
 * That avoids drawing the ground twice, and still leaves something to look at when they are switched off.
 */
export function createViewer(container) {
    // Start at about noon in the place being shown, so sunlight is useful when it is switched on.
    const noon = new Date();
    noon.setUTCHours(12 - Math.round(config.start.lon / 15), 0, 0, 0);

    const viewer = new Cesium.Viewer(container, {
        baseLayer: false,            // imagery is added by the "satellite" layer
        geocoder: false,             // replaced by ui/searchBar.js
        baseLayerPicker: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false,              // replaced by ui/inspector.js
        selectionIndicator: false,
        animation: true,             // both hidden by CSS until time is switched on
        timeline: true,
        scene3DOnly: true,
        requestRenderMode: true,     // draw only when something changes: call scene.requestRender() after your own edits
        maximumRenderTimeChange: 0,  // ...and whenever the clock moves
        clockViewModel: new Cesium.ClockViewModel(new Cesium.Clock({ currentTime: Cesium.JulianDate.fromDate(noon), shouldAnimate: false }))
    });

    const { scene } = viewer;
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#16202c');

    // The viewer's own click handling is replaced by core/picker.js
    const clicks = viewer.screenSpaceEventHandler;
    clicks.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_CLICK);
    clicks.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

    return viewer;
}

/** Sunlight and shadows. Google's 3D Tiles have light baked into the photos, so this mostly affects your own layers. */
export function setSunlight(viewer, on) {
    viewer.scene.globe.enableLighting = on;
    viewer.shadows = on;
    viewer.scene.requestRender();
}

/** Shows or hides the clock and timeline. */
export function setTimeline(viewer, on) {
    document.body.classList.toggle('time-on', on);
    viewer.forceResize(); // moves the credits above the timeline: Google's must stay readable
    viewer.scene.requestRender();
}
