// Per-format preference memory + per-document reading position
// (reader-chrome design, docs/design/reader-chrome.md).
//
// engine.format() is a STORAGE NAMESPACE only — the UI never branches on it
// (red line 2); reading positions key on Location.docId instead, so two
// books of the same format remember independent places. Storage access is
// fail-soft by design: private modes and quotas must never break reading —
// every access is guarded and a failure reads as "nothing saved" (prefs
// then live in memory for the session).

/** @param {string} format */
const formatKey = (format) => `dk-prefs:${format}`;
/** @param {string} docId */
const positionKey = (docId) => `dk-position:${docId}`;

/**
 * @param {Storage | undefined} store
 * @param {string} key
 * @returns {Record<string, unknown> | null}
 */
const readJson = (store, key) => {
  try {
    const raw = store?.getItem(key);
    return raw ? /** @type {Record<string, unknown>} */ (JSON.parse(raw)) : null;
  } catch {
    return null; // corrupt entry or unavailable storage: read as empty
  }
};

/**
 * @param {Storage | undefined} store
 * @param {string} key
 * @param {unknown} value
 */
const writeJson = (store, key, value) => {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    /* quota/private mode: preferences stay in-memory for this session */
  }
};

/**
 * Format-scoped preferences — the size/layout choices the user makes in the
 * chrome. Open shape; known keys: fontSize (px), zoom (multiplier), spread,
 * direction, scrollMode, railOpen (written as their controls land).
 *
 * @param {object} options
 * @param {string} options.format Engine format id (storage namespace).
 * @param {Storage} [options.storage] Defaults to window.localStorage.
 * @returns {{ get: () => Record<string, unknown>, save: (patch: Record<string, unknown>) => void }}
 */
export function createFormatPrefs({ format, storage }) {
  const store = storage ?? globalThis.localStorage;
  /** @type {Record<string, unknown>} */
  let state = readJson(store, formatKey(format)) ?? {};
  return {
    get: () => state,
    /**
     * Merge-patch and persist. In-memory state updates even when the write
     * fails, so the session stays self-consistent.
     */
    save: (patch) => {
      state = { ...state, ...patch };
      writeJson(store, formatKey(format), state);
    },
  };
}

/**
 * Reading position per document. Locations are stored verbatim — engines
 * pick the most exact addressable field on goTo, and the format prefs
 * restore the same layout (font size / zoom) that produced the saved
 * pagination, so layout-derived fields stay valid.
 *
 * @param {Storage} [storage] Defaults to window.localStorage.
 * @returns {{ save: (docId: string, location: object) => void, load: (docId: string) => object | null }}
 */
export function createPositionStore(storage) {
  const store = storage ?? globalThis.localStorage;
  return {
    save: (docId, location) => {
      if (docId) {
        writeJson(store, positionKey(docId), location);
      }
    },
    load: (docId) => (docId ? readJson(store, positionKey(docId)) : null),
  };
}
