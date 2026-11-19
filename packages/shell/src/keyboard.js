// Document-level key navigation owned by the shell. Binds window keydown
// and — because key events do not bubble out of same-origin sandboxed
// iframes (the reflowing engines' reading surface) — also attaches the same
// handler to every accessible iframe document under root, discovered via
// MutationObserver (EPUB frames are recreated per section).
//
// Fail-soft by design: cross-origin frames of some future engine silently
// miss keys (contentDocument access throws, we move on).
//
// RTL arrow semantics are out of scope here (same posture as the paginator's
// untested-RTL note); ←/→ always map to prev/next.

/**
 * @param {object} options
 * @param {HTMLElement} options.root Shell root element.
 * @param {() => void} options.onPrev
 * @param {() => void} options.onNext
 * @param {() => boolean} options.onEscape Return true when consumed (e.g. the
 *   outline panel was open); focus handling is the callback's business.
 * @param {(event: KeyboardEvent) => boolean} [options.onKey] First crack at
 *   any non-escape key from a non-editable target — runs BEFORE the modifier
 *   guards so combinations like "?" (Shift) and Ctrl +/- reach it. Return
 *   true to consume (default prevented by the dispatcher).
 * @param {AbortSignal} options.signal
 * @returns {{ destroy: () => void }}
 */
export function attachKeyNav({ root, onPrev, onNext, onEscape, onKey, signal }) {
  const isEditable = (target) =>
    target instanceof Element &&
    (target.closest("input, select, textarea, [contenteditable]") != null ||
      target.isContentEditable);

  const handleKey = (event) => {
    // Escape must work even from editable targets (the jump input's Escape
    // closes the panel rather than clearing the field).
    if (event.key === "Escape") {
      if (onEscape()) {
        event.preventDefault();
      }
      return;
    }
    if (event.defaultPrevented || isEditable(event.target)) {
      return;
    }
    if (onKey && onKey(event)) {
      event.preventDefault();
      return;
    }
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey // shift+arrows are text selection
    ) {
      return;
    }
    // Space activates focused buttons; only treat it as a turn when nothing
    // actionable is focused (page body or the shell root).
    if (event.key === " " && !(event.target === document.body || event.target === root)) {
      return;
    }
    switch (event.key) {
      case "ArrowRight":
      case "PageDown":
      case " ":
        event.preventDefault();
        onNext();
        break;
      case "ArrowLeft":
      case "PageUp":
        event.preventDefault();
        onPrev();
        break;
      default:
        break;
    }
  };

  window.addEventListener("keydown", handleKey, { signal });

  // Reflowing engines recreate their iframe per section, and an iframe's
  // document object is swapped when content loads (the initial about:blank
  // document is replaced) — so re-check on every mutation and dedupe by the
  // DOCUMENT, not the iframe element.
  const seenDocs = new WeakSet();
  const attachFrames = () => {
    for (const iframe of root.querySelectorAll("iframe")) {
      let doc = null;
      try {
        doc = iframe.contentDocument;
      } catch {
        continue; // cross-origin: keys from this frame stay its own
      }
      if (!doc || seenDocs.has(doc)) {
        continue;
      }
      seenDocs.add(doc);
      doc.addEventListener("keydown", handleKey, { signal });
    }
  };
  attachFrames();
  const observer = new MutationObserver(attachFrames);
  observer.observe(root, { childList: true, subtree: true });
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
    },
    { once: true }
  );

  return {
    destroy: () => {
      observer.disconnect();
      // window/iframe listeners die with the signal's abort() by the caller.
    },
  };
}
