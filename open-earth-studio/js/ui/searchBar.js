import * as Cesium from 'cesium';
import { keys } from '../core/keys.js';
import { el } from './dom.js';

/** Search box: a place name, or "lat, lon", or "lat, lon, distance in metres". */
export function createSearchBar(app, form) {
    const input = form.querySelector('input');
    const results = form.querySelector('ul');
    let run = 0;

    const close = () => { results.hidden = true; results.replaceChildren(); };

    const go = (place) => {
        close();
        input.value = place.name;
        if (place.destination instanceof Cesium.Rectangle) { app.camera.flyToRectangle(place.destination); return; }
        const at = Cesium.Cartographic.fromCartesian(place.destination);
        app.camera.flyTo({ lon: Cesium.Math.toDegrees(at.longitude), lat: Cesium.Math.toDegrees(at.latitude) });
    };

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) { return; }
        const point = readCoordinates(text);
        if (point) { close(); app.camera.flyTo(point); return; }

        const mine = ++run; // ignore answers to an older search
        try {
            const found = await findPlaces(app, text);
            if (mine !== run) { return; }
            if (!found.length) { app.events.emit('message', { text: `No place found for "${text}"` }); return; }
            if (found.length === 1) { go(found[0]); return; }
            results.replaceChildren(...found.slice(0, 6).map((place) => el('li', {}, el('button', { type: 'button', onclick: () => go(place) }, place.name))));
            results.hidden = false;
        } catch (error) {
            console.warn('Search failed', error);
            app.events.emit('message', { text: 'Search is not available right now', error: true });
        }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); input.blur(); } });
    document.addEventListener('pointerdown', (e) => { if (!form.contains(e.target)) { close(); } });
}

/** "39.95, -75.16" or "39.95, -75.16, 800" */
export function readCoordinates(text) {
    const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)(?:\s*[,\s]\s*(\d+(?:\.\d+)?))?\s*$/);
    if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) { return null; }
    return { lat: +m[1], lon: +m[2], range: m[3] ? Math.max(20, +m[3]) : 900 };
}

/** Returns [{ name, destination: Rectangle | Cartesian3 }]. */
async function findPlaces(app, text) {
    if (app.layers.isShowing('google3d')) {
        // Google's terms: its 3D Tiles may only be used together with Google's geocoder
        const service = keys.google
            ? new Cesium.GoogleGeocoderService({ key: keys.google })
            : new Cesium.IonGeocoderService({ scene: app.viewer.scene, geocodeProviderType: Cesium.IonGeocodeProviderType.GOOGLE });
        const list = (await service.geocode(text)) ?? [];
        if (service.credit) { app.viewer.creditDisplay.addStaticCredit(service.credit); }
        return list.map((r) => ({ name: r.displayName, destination: r.destination }));
    }
    // Photon: free search on OpenStreetMap data
    const reply = await fetch(`https://photon.komoot.io/api/?limit=6&lang=en&q=${encodeURIComponent(text)}`);
    if (!reply.ok) { throw new Error(`Photon answered ${reply.status}`); }
    app.viewer.creditDisplay.addStaticCredit(new Cesium.Credit('Search: Photon, OpenStreetMap contributors'));
    return (await reply.json()).features.map(({ properties: p, geometry }) => ({
        name: [...new Set([p.name, p.city, p.state, p.country])].filter(Boolean).join(', '),
        destination: p.extent // west, north, east, south
            ? Cesium.Rectangle.fromDegrees(p.extent[0], p.extent[3], p.extent[2], p.extent[1])
            : Cesium.Cartesian3.fromDegrees(...geometry.coordinates)
    }));
}
