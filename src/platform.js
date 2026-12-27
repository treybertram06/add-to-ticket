// Firefox exposes `browser`, Chrome exposes `chrome`. Both return promises.
export const api = globalThis.browser ?? globalThis.chrome;
