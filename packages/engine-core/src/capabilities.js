// CapabilityFlags — what an engine can do, declared as data.
//
// The two axis fields (pagination, address) are the P1/P2 properties from
// the research doc (§8.1): they are the ONLY intrinsic differences between
// formats, and every behavioral divergence the host must respect
// (zoom semantics, page-count availability, completion semantics,
// annotation anchoring) is a consequence of these two values. UI code must
// branch on capabilities, never on `format` (red line 2).

/**
 * @typedef {"stable" | "reflowing"} PaginationMode
 * - "stable": page count and unit boundaries are document data (PDF, FXL,
 *   CBZ). View parameters only rescale presentation; completion is
 *   observable; zoom = scale.
 * - "reflowing": pagination is computed at reading time from view
 *   parameters (EPUB, MOBI, TXT). Page count is unknown until layout and
 *   changes with context; completion is best-effort; zoom ≡ font size.
 */

/**
 * @typedef {"spatial" | "positional"} AddressNature
 * - "spatial": positions are page-relative coordinates (PDF dest arrays,
 *   quadPoints). Addresses survive re-render, not re-layout.
 * - "positional": positions are content anchors (CFI, text anchors).
 *   Addresses survive relayout — this is what makes annotations durable in
 *   reflowable formats.
 */

/**
 * @typedef {Object} CapabilityFlags
 * @property {PaginationMode} pagination P1 — pagination stability.
 * @property {AddressNature} address P2 — address nature.
 * @property {"canvas" | "dom"} delivery Red line 5 — the delivery dimension
 *   is part of the interface: canvas (raster) vs dom (live document).
 * @property {boolean} reflow Whether view parameters can change pagination
 *   (true implies pagination:"reflowing").
 * @property {boolean} textStyle Whether text styling (font size, family,
 *   line height) is adjustable.
 * @property {boolean} outline Whether getOutline returns a real tree.
 * @property {boolean} [zoom] Whether presentation size is adjustable through
 *   the optional setZoom/getZoom methods (presentation scale). Meaningful
 *   for pagination:"stable" engines; reflowing engines own size through
 *   textStyle + setStyle instead — the two must not both be on.
 * @property {boolean} [zoomFit] Whether setZoom ALSO accepts viewer fit
 *   values ("auto" | "page-fit" | "page-width") beside numeric multipliers
 *   — engines that recompute layout to fit the viewport. UI fit rows are
 *   gated on this flag (checked only when zoom is on).
 * @property {boolean} annotationEditing Whether annotations can be
 *   created/edited through the engine (annotation anchoring is engine-native).
 * @property {string[]} [annotationTools] Which annotation tools the engine
 *   provides — a subset of the shared vocabulary "highlight" | "freetext" |
 *   "ink" | "stamp" | "signature" | "comment". Drives the annotation rail's
 *   tool list as data: engines declare, the shell renders exactly that.
 * @property {boolean} tts Whether text-to-speech ranges are available.
 * @property {boolean} [search] Whether full-text search is available through
 *   the optional `search(query)` method (streams Location matches). Drives the
 *   toolbar search cluster — the UI reserves its slot for engines that grow it.
 * @property {boolean} [textSelection] Whether content exposes a selectable
 *   text layer (drives the selection toolbar; image-only formats lack it).
 * @property {boolean} [spread] Whether the optional `setSpread(mode:
 *   "single" | "double")` method is available (page-pair presentation).
 *   Engines whose view parameters can be restored from persistence should
 *   also expose `getSpreadMode()` — the UI polls it instead of assuming
 *   the default (same for scrollMode below).
 * @property {boolean} [direction] Whether the optional `setDirection()`
 *   method is available (reading direction, e.g. right-to-left comics).
 * @property {boolean} [scrollMode] Whether the optional `setScrollMode()`
 *   method is available (continuous / paginated / horizontal scrolling);
 *   expose `getScrollMode()` when the mode can outlive the session.
 * @property {boolean} [rotate] Whether the optional `rotate()` method is
 *   available (fixed-layout page rotation).
 * @property {boolean} [presentation] Whether the optional `presentation()`
 *   method is available (fullscreen page-at-a-time projection).
 * @property {boolean} [print] Whether the optional `print()` method is
 *   available (host-ready print pipeline).
 * @property {boolean} [thumbnails] Whether page thumbnails are available
 *   through the sidebar (drives the thumbnails sidebar tab).
 * @property {boolean} [attachments] Whether embedded attachments are
 *   available (drives the attachments sidebar tab).
 */

/**
 * Runtime shape check for capability objects. Hosts should treat engines
 * whose capabilities fail this check as unusable.
 *
 * @param {unknown} caps
 * @returns {{ok: boolean, missing: string[], invalid: string[]}}
 */
export function validateCapabilities(caps) {
  const missing = [];
  const invalid = [];
  const required = ["pagination", "address", "delivery", "reflow"];
  const enums = {
    pagination: ["stable", "reflowing"],
    address: ["spatial", "positional"],
    delivery: ["canvas", "dom"],
  };
  if (typeof caps !== "object" || caps === null) {
    return { ok: false, missing: required, invalid: [] };
  }
  for (const key of required) {
    // @ts-expect-error index access on validated object
    if (caps[key] === undefined) {
      missing.push(key);
    }
  }
  for (const [key, allowed] of Object.entries(enums)) {
    // @ts-expect-error index access on validated object
    if (caps[key] !== undefined && !allowed.includes(caps[key])) {
      invalid.push(`${key} must be one of ${allowed.join(" | ")}`);
    }
  }
  return { ok: missing.length === 0 && invalid.length === 0, missing, invalid };
}
