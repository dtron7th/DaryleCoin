/**
 * A very small event bus. Modules talk through it instead of calling each other,
 * so a feature can be added or removed without touching the rest.
 *
 * Events used by the app:
 *   pick            { kind, name, layer, position, properties, raw }   something was clicked
 *   hover           same shape, only while app.picker.hover is true
 *   camera          { lon, lat, altitude, aboveGround, heading, pitch } (degrees, metres)
 *   layers          a layer was added, changed or removed. Payload: { layer, change }
 *   tool            { id | null } the active tool changed
 *   message         { text, error } shown as a short notice
 */
export class Events {
    #listeners = new Map();

    /** Listen. Returns a function that stops listening. */
    on(name, fn) {
        if (!this.#listeners.has(name)) { this.#listeners.set(name, new Set()); }
        this.#listeners.get(name).add(fn);
        return () => this.#listeners.get(name).delete(fn);
    }

    emit(name, payload) {
        for (const fn of [...(this.#listeners.get(name) ?? [])]) {
            // one broken listener must not stop the others
            try { fn(payload); } catch (error) { console.error(`Listener for "${name}" failed`, error); }
        }
    }
}
