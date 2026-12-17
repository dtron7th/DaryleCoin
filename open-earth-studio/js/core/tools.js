/**
 * Tools change what a click does. Only one is active at a time. A tool is a plain object:
 *
 *   app.tools.register({
 *       id: 'my-tool', label: 'My tool', hint: 'What to do',
 *       activate(app) {},            // optional
 *       deactivate(app) {},          // optional
 *       onPick(pick, app) {}         // return false to let the normal inspector handle the click too
 *   });
 */
export class ToolManager {
    #app;
    #active = null;
    list = [];

    constructor(app) { this.#app = app; }

    get active() { return this.#active; }

    register(tool) {
        this.list.push(tool);
        this.#app.events.emit('tool', { id: this.#active?.id ?? null });
    }

    /** Turns a tool on, or off when it is already on. */
    toggle(id) {
        const next = this.#active?.id === id ? null : this.list.find((t) => t.id === id) ?? null;
        this.#active?.deactivate?.(this.#app);
        this.#active = next;
        next?.activate?.(this.#app);
        if (next?.hint) { this.#app.events.emit('message', { text: next.hint }); }
        this.#app.events.emit('tool', { id: next?.id ?? null });
    }

    /** Called by the picker. True = the tool used this click. */
    handlePick(pick) {
        if (!this.#active?.onPick) { return false; }
        return this.#active.onPick(pick, this.#app) !== false;
    }
}
