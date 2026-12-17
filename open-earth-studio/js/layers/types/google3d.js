import * as Cesium from 'cesium';
import { keys } from '../../core/keys.js';
import { tilesetHandle } from './tileset.js';

/**
 * Google Photorealistic 3D Tiles, through a Google Maps key or a Cesium ion token.
 * Google's rules: its credits must stay visible, the tiles may not be stored or used to extract data,
 * and only Google's geocoder may be used with them (ui/searchBar.js takes care of that).
 */
export const google3d = {
    type: 'google3d',

    async create(app) {
        if (!keys.any) { throw new Error('Needs a Google Maps key or a Cesium ion token'); }
        // without a Google key this loads the same tiles through Cesium ion
        const tiles = await Cesium.createGooglePhotorealistic3DTileset(
            { key: keys.google || undefined, onlyUsingWithGoogleGeocoder: true },
            { showCreditsOnScreen: true, shadows: Cesium.ShadowMode.DISABLED } // shadows are already in the photos
        );
        const handle = tilesetHandle(app, tiles);
        delete handle.flyTo; // it covers the whole planet
        return handle;
    }
};
