/**
 * Makes an element: el('button', { class: 'x', onclick: fn }, 'Text', otherElement)
 * Text is always inserted as text, never as HTML, so names and properties from data files cannot inject code.
 */
export function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (name.startsWith('on')) { node.addEventListener(name.slice(2), value); }
        else if (typeof value === 'boolean') { node[name] = value; }
        else if (value !== undefined && value !== null) { node.setAttribute(name, value); }
    }
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
}

export const formatMetres = (m) => (m === undefined ? '-' : Math.abs(m) >= 10000 ? `${(m / 1000).toFixed(1)} km` : `${m.toFixed(m < 100 ? 1 : 0)} m`);
export const formatDegrees = (v, plus, minus) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? plus : minus}`;
