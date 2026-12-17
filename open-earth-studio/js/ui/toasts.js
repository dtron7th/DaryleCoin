import { el } from './dom.js';

/** Short notices: app.events.emit('message', { text: 'Saved' }) */
export function createToasts(app, container) {
    app.events.on('message', ({ text, error }) => {
        const note = el('div', { class: error ? 'glass error' : 'glass' }, text);
        container.append(note);
        setTimeout(() => note.remove(), error ? 7000 : 3500);
    });
}
