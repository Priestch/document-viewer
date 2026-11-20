// DocumentEngine — the one interface every format engine implements.
//
// Validated end-to-end by the engine spike (2026-10-13): both a PDF and an
// EPUB engine passed a 12-method shape assertion and the full
// open → mount → goTo → getPosition → restore round-trip. The JSDoc below
// is the contract; JS has no interfaces, so `assertEngineShape` enforces
// the method surface at runtime.

/**
 * @typedef {import("./location.js").Location} Location
 * @typedef {import("./capabilities.js").CapabilityFlags} CapabilityFlags
 */

/**
 * @typedef {Object} AnnotationToolProps
 * @property {string} [color] Hex color for the active tool.
 * @property {number} [thickness] Stroke thickness (ink / free highlight).
 * @property {number} [opacity] 0–1 alpha.
 * @property {number} [size] Font size in px (text tools).
 */

/**
 * @typedef {Object} AnnotationState
 * @property {boolean} dirty Whether unsaved annotation edits exist (drives
 *   the shell's green dirty dots on the ⋯ toggle and the Save item).
 * @property {boolean} [canUndo] Whether undoAnnotation() would do anything.
 * @property {boolean} [canRedo] Whether redoAnnotation() would do anything.
 */

/**
 * @typedef {Object} OutlineItem
 * @property {string} label
 * @property {string} [href] Engine-native address (CFI / PDF dest string).
 * @property {OutlineItem[]} [subitems]
 */

/**
 * @typedef {Object} EngineMetadata
 * @property {string | null} title
 * @property {string | null} author
 */

/** @typedef {string | URL | File | Blob | ArrayBuffer | Uint8Array} DocumentSource */

/**
 * @typedef {Object} DocumentEngine
 * @property {() => string} format The registered format identifier ("pdf", "epub").
 * @property {() => CapabilityFlags} capabilities Declared as data; hosts branch on
 *   these, never on `format` (red line 2).
 * @property {(source: DocumentSource) => Promise<void>} open Load the document:
 *   structure and metadata become available; content units stay lazy.
 * @property {() => Promise<EngineMetadata>} getMetadata
 * @property {() => Promise<OutlineItem[]>} getOutline
 * @property {(container: HTMLElement) => Promise<void>} mount Attach the engine's
 *   presentation to a host container (canvas for delivery:"canvas", an iframe
 *   subtree for delivery:"dom"). The engine owns everything inside.
 * @property {(loc: Location) => Promise<void>} goTo Navigate to a Location
 *   (strong fields, nativeAddress, or percentage — engine picks the most exact
 *   form available).
 * @property {() => Promise<Location>} getPosition Current position as a v1
 *   Location (research doc §3: modeled after foliate's richer relocate shape).
 * @property {() => Promise<void>} next Unified page-turn primitive.
 * @property {() => Promise<void>} prev
 * @property {(href: string) => Promise<{index: number, anchor: (doc: Document) => Range | Element | number | null} | null>} resolveHref
 *   Resolve an engine-native link address (TOC href, outline dest) to a unit
 *   index plus a lazy anchor resolved against the loaded document. Engines
 *   without DOM-backed documents resolve to a numeric anchor or null. The
 *   anchor is LAZY: hosts return the function untouched; whoever navigates
 *   evaluates it against the then-loaded document.
 * @property {(href: string) => Promise<void>} [goToRef] OPTIONAL. Navigate to
 *   an engine-native address exactly as produced by getOutline()
 *   OutlineItem.href (same input space as resolveHref). MUST use the same
 *   navigation path as goTo, so the "relocate" contract applies unchanged
 *   (fires before the promise resolves). Rejects (throws, no "error" event)
 *   for addresses it cannot resolve. External URLs (http/https/mailto) are
 *   outside this contract — hosts intercept them before calling.
 * @property {(multiplier: number) => Promise<void>} [setZoom] OPTIONAL, gated
 *   by capabilities.zoom. 1.0 = the engine's default presentation size.
 *   Presentation scale — meaningful for pagination:"stable" engines (PDF).
 *   Reflowing engines adjust size through setStyle instead (zoom ≡ font
 *   size there was a disguise that fought the typography state). Engines
 *   clamp to [0.5, 3.0].
 * @property {() => Promise<number>} [getZoom] OPTIONAL, gated by
 *   capabilities.zoom. Current multiplier (1.0 before any setZoom) — the
 *   initial-paint source for hosts.
 * @property {(patch: object) => void} [setStyle] OPTIONAL, gated by
 *   capabilities.textStyle. Live typography update — restyles in place,
 *   never reloads the document. Patch shape (all keys optional):
 *   {fontSize: "16px", fontFamily: string, lineHeight: number,
 *    justify: boolean, hyphenate: boolean}.
 * @property {() => Promise<object>} [getStyle] OPTIONAL, gated by
 *   capabilities.textStyle. Current typography state — the initial-paint
 *   source for hosts. A copy; callers patch through setStyle.
 * @property {(tool: string | null) => Promise<void>} [setAnnotationTool]
 *   OPTIONAL, gated by capabilities.annotationEditing. Activate an
 *   annotation tool — one of the ids listed in capabilities.annotationTools
 *   ("highlight" | "freetext" | "ink" | ...) — or pass null to return to
 *   plain reading.
 * @property {(patch: AnnotationToolProps) => void} [setAnnotationProps]
 *   OPTIONAL. Adjust the ACTIVE tool's properties. Semantic keys — the
 *   engine maps them onto its native parameters and ignores the ones
 *   meaningless for the tool. All keys optional:
 *   {color: "#rrggbb", thickness: number, opacity: 0–1, size: number(px)}.
 * @property {() => Promise<void>} [undoAnnotation] OPTIONAL / symmetrical
 *   [redoAnnotation]: annotation edit history, reflected through the
 *   "annotationstate" event's canUndo/canRedo.
 * @property {() => Promise<void>} [save] OPTIONAL. Persist edits back to the
 *   document format (hosts surface it through the overflow menu's File
 *   group; unsaved changes show the dirty dots).
 * @property {() => AsyncIterableIterator<{str: string, page?: number, index?: number}>} getTextContent
 *   Stream text content for search/export. Geometry is engine-native and
 *   deliberately not unified (research doc §4).
 * @property {(name: "error" | "relocate", cb: (payload: Error | Location) => void) => void} on
 *   Subscribe to engine events:
 *   - "error": payload is an Error. Bridges formats that lack an error
 *     channel (foliate swallows failures into console.warn — spike gap B).
 *   - "relocate": payload is a v1 Location, built by the same code path as
 *     getPosition(). See the relocate contract below.
 * @property {() => void} destroy Release all resources (iframes, blob URLs,
 *   workers). The engine is unusable afterwards.
 */

// The "relocate" event contract:
//
// When it fires:
// - once after mount() establishes the initial position;
// - after every subsequent change a getPosition() call would observe (page
//   turns, goTo, user scrolling). For command-driven changes (goTo/next/
//   prev) it fires BEFORE that call's promise resolves, always AFTER the
//   engine's internal state is updated (an immediately-following
//   getPosition() agrees with the payload). Delivery may be sync or async.
//
// Payload:
// - exactly what getPosition() would return at that moment — same versioned
//   Location, percentage always present. Engines MUST build both through
//   the same helper so the two shapes cannot drift apart. No event-wrapper
//   object ({location, reason} &co.) in v1; a richer sibling event can be
//   added later without breaking anyone.
// - listener exceptions must not escape (per-listener try/catch, same as
//   the "error" channel).
// - duplicates: engines SHOULD avoid redundant emissions; hosts MUST
//   tolerate them (shells dedupe against the last rendered state).
// - "annotationstate": OPTIONAL, gated by capabilities.annotationEditing.
//   Payload is an AnnotationState ({dirty, canUndo, canRedo}); emitted
//   whenever the annotation edit state changes (edits, undo/redo, save).
//   Same listener and duplicate rules as "relocate".
//
// Support level: OPTIONAL for third-party engines, REQUIRED for first-party
// ones. assertEngineShape deliberately does not check it — relocate is a
// pure optimization over polling getPosition() (every host has a working
// fallback), so absence marks an unoptimized engine, not an incapable one;
// failing it would reject engines for zero functional gain. "error" has no
// such fallback, which is why its support is part of the method contract.

// Optional methods — goToRef / setZoom / getZoom:
//
// Deliberately NOT in ENGINE_METHODS / assertEngineShape, for the same
// reason as "relocate": their absence marks a less-capable engine, not an
// invalid one. Hosts gate on the corresponding capability (outline, zoom)
// plus a typeof check, and degrade gracefully (no outline panel, no zoom
// controls) when either is missing.

/** The validated method surface (spike-verified). */
export const ENGINE_METHODS = [
  "open",
  "getMetadata",
  "getOutline",
  "goTo",
  "getPosition",
  "resolveHref",
  "getTextContent",
  "mount",
  "next",
  "prev",
  "destroy",
  "on",
];

/**
 * Assert the DocumentEngine method surface at runtime. Used by engine
 * authors (self-check) and by tests; hosts normally trust registered
 * engines.
 *
 * @param {unknown} engine
 * @returns {{ok: boolean, missing: string[]}}
 */
export function assertEngineShape(engine) {
  const missing = ENGINE_METHODS.filter(
    (m) => typeof (/** @type {any} */ (engine)?.[m]) !== "function"
  );
  return { ok: missing.length === 0, missing };
}
