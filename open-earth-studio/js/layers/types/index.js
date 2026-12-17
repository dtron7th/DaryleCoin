import { satellite } from './satellite.js';
import { google3d } from './google3d.js';
import { tileset } from './tileset.js';
import { model } from './model.js';
import { geojson, kml, czml } from './overlays.js';

/** Add your own layer type: write a file like the ones here and put it in this list. */
export const layerTypes = [satellite, google3d, tileset, model, geojson, kml, czml];
