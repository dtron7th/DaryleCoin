/** Accepts a web address or a File picked from disk, and gives back something Cesium can load. */
export function toUrl(source) {
    if (source instanceof Blob) {
        const url = URL.createObjectURL(source);
        return { url, release: () => URL.revokeObjectURL(url) };
    }
    return { url: String(source).trim(), release: () => {} };
}
