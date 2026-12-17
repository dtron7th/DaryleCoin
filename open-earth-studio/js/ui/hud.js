import { el, formatDegrees, formatMetres } from './dom.js';

/** Camera coordinates and altitude. Add your own read-out: const set = hud.addField('Speed'); set('12 m/s'); */
export function createHud(app, container) {
    const addField = (label) => {
        const value = el('b', {}, '-');
        container.append(el('span', {}, label, value));
        return (text) => { if (value.textContent !== text) { value.textContent = text; } };
    };
    const lat = addField('Lat'), lon = addField('Lon'), altitude = addField('Altitude'), above = addField('Above ground'), heading = addField('Heading'), tilt = addField('Tilt');

    app.events.on('camera', (c) => {
        lat(formatDegrees(c.lat, 'N', 'S'));
        lon(formatDegrees(c.lon, 'E', 'W'));
        altitude(formatMetres(c.altitude)); // above the WGS84 ellipsoid, the zero that GPS uses
        above(formatMetres(c.aboveGround));
        heading(`${Math.round(c.heading) % 360}°`);
        tilt(`${Math.round(c.pitch)}°`);
    });
    return { addField };
}
