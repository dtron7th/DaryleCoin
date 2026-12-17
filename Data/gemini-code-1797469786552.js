import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";

// 1. Tokens & API Keys (replace with your own or environment variables)
Cesium.Ion.defaultAccessToken = "YOUR_CESIUM_ION_TOKEN";
const GOOGLE_MAPS_API_KEY = "YOUR_GOOGLE_MAPS_API_KEY";

// 2. Initialize Viewer
// When using Google Photorealistic 3D Tiles as the global base layer,
// `globe: false` avoids double-rendering default terrain/imagery underneath.
const viewer = new Cesium.Viewer("cesiumContainer", {
  globe: false,
  geocoder: Cesium.IonGeocoderType.GOOGLE,
  timeline: true,
  animation: true,
});

// Optional: Enable shadows and realistic sun lighting
viewer.scene.globe.enableLighting = true;
viewer.shadows = true;

// 3. Load Google Photorealistic 3D Tiles (citywide photogrammetry buildings)
async function loadGooglePhotorealisticBuildings() {
  try {
    const googleTileset = await Cesium.createGooglePhotorealistic3DTileset({
      key: GOOGLE_MAPS_API_KEY,
    });
    viewer.scene.primitives.add(googleTileset);
    return googleTileset;
  } catch (err) {
    console.error("Failed to load Google Photorealistic 3D Tiles:", err);
  }
}

// 4. Load Scanned 3D Tiles (Cesium ion Asset ID OR self-hosted tileset.json URL)
// Works for tiled photogrammetry, reality meshes, point clouds, or Gaussian splats
async function loadScannedTileset({ ionAssetId = null, url = null }) {
  try {
    const resource = ionAssetId
      ? await Cesium.IonResource.fromAssetId(ionAssetId)
      : url;
    if (!resource) return null;

    const tileset = await Cesium.Cesium3DTileset.fromUrl(resource);
    viewer.scene.primitives.add(tileset);
    return tileset;
  } catch (err) {
    console.error("Failed to load scanned 3D tileset:", err);
  }
}

// 5. Place a Custom Scanned or Blender/CAD .glb/.gltf Model at GPS Coordinates
function placeCustom3DModel({ uri, lon, lat, height = 0, scale = 1.0, name = "Custom Asset" }) {
  const position = Cesium.Cartesian3.fromDegrees(lon, lat, height);
  const heading = Cesium.Math.toRadians(0);
  const pitch = 0;
  const roll = 0;
  const orientation = Cesium.Transforms.headingPitchRollQuaternion(
    position,
    new Cesium.HeadingPitchRoll(heading, pitch, roll)
  );

  return viewer.entities.add({
    name,
    position,
    orientation,
    model: {
      uri, // e.g. "/models/custom_building.glb"
      scale,
    },
  });
}

// 6. Load GeoJSON / KML / CZML Overlays (pins, areas, routes, or 4D time tracks)
async function loadOverlayData({ geoJsonUrl = null, kmlUrl = null, czmlUrl = null }) {
  if (geoJsonUrl) {
    const ds = await Cesium.GeoJsonDataSource.load(geoJsonUrl, { clampToGround: true });
    await viewer.dataSources.add(ds);
  }
  if (kmlUrl) {
    const ds = await Cesium.KmlDataSource.load(kmlUrl, { camera: viewer.camera, canvas: viewer.canvas });
    await viewer.dataSources.add(ds);
  }
  if (czmlUrl) {
    const ds = await Cesium.CzmlDataSource.load(czmlUrl);
    await viewer.dataSources.add(ds);
  }
}

// 7. Example Flight to a Location (e.g., Center City Philadelphia)
function flyTo(lon, lat, height = 650, pitchDeg = -35) {
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
    orientation: {
      heading: Cesium.Math.toRadians(0),
      pitch: Cesium.Math.toRadians(pitchDeg),
      roll: 0,
    },
  });
}

// --- Boot App ---
await loadGooglePhotorealisticBuildings();

// Example: Uncomment and plug in your own scanned data sources
// await loadScannedTileset({ ionAssetId: 123456 });
// await loadScannedTileset({ url: "/data/my_scan/tileset.json" });
// placeCustom3DModel({ uri: "/models/building.glb", lon: -75.1635, lat: 39.9526, height: 10 });
// await loadOverlayData({ geoJsonUrl: "/data/points_of_interest.geojson" });

flyTo(-75.1635, 39.9526, 650, -35);