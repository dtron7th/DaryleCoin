import * as Cesium from 'cesium';
import { config } from '../config.js';

/**
 * Finds the API keys: config.js first, then whatever was pasted into the app.
 * The storage name is shared with Open Earth, so a key pasted there works here too.
 */
const STORE = 'Open_Earth_3D_Key';

const readSaved = () => { try { return localStorage.getItem(STORE) ?? ''; } catch { return ''; } };
const isGoogleKey = (key) => key.startsWith('AIza');

export const keys = {
    get google() { const s = readSaved(); return config.keys.google || (isGoogleKey(s) ? s : ''); },
    get ion() { const s = readSaved(); return config.keys.ion || (s && !isGoogleKey(s) ? s : ''); },
    get any() { return Boolean(this.google || this.ion); },

    save(key) {
        try { if (key) { localStorage.setItem(STORE, key); } else { localStorage.removeItem(STORE); } } catch { return false; }
        this.apply();
        return true;
    },
    /** Hands the ion token to Cesium. Call before anything uses an ion asset. */
    apply() { Cesium.Ion.defaultAccessToken = this.ion; }
};
