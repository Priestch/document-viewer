---
title: Unified Shell & Mobile Chrome
description: Capabilities-driven reader chrome with responsive desktop, compact, and mobile layouts, adaptive page input, and bottom sheets.
order: 5
---

`@document-kits/viewer/shell` provides `createShell(engine, options)`, wrapping any `DocumentEngine` host element with a unified toolbar, status bar, outline drawer, overflow menu (`⋯`), keyboard shortcuts dialog (`?`), and immersive mode (`F`).

## Responsive Breakpoints (`@container dk-shell`)

The shell uses CSS container queries (`container: dk-shell / inline-size`) so it adapts to its **mounted container width**, not just the browser viewport:

- **Desktop (`> 760px`)**: Symmetric 3-zone grid (`[Sidebar · Prev · Page/Total · Next]` left, `[Size/Zoom Readout]` centered, `[Search · More]` right) + full status bar with shortcuts entry.
- **Compact (`641px–760px`)**: Flex toolbar (`space-between`) so expanded multi-digit page inputs never collide with the centered zoom/typography group.
- **Mobile (`<= 640px`)**:
  - **Top bar (44px)**: Left = Sidebar toggle + dynamic page jump input `/ total`; Right = Size/Zoom readout + Search + `⋯` More.
  - **Bottom bar (44px)**: Thumb-friendly `Prev` and `Next` buttons flanking the position label and reading progress bar.
  - **Bottom sheets**: The `⋯` overflow menu and Zoom/Font-Size popovers dock to the bottom as rounded sheets with touch-sized (`40px`) targets and an inline stepper (`−` / `+`) that keeps the sheet open while adjusting.

## Dynamic Page Number Input

For large documents (1,000+ or 10,000+ pages), `.dk-shell-jump` dynamically updates `--dk-jump-ch` based on `totalPages`, `max`, and live user input, suppresses native number spin buttons, and uses `font-size: 16px` on mobile to prevent iOS Safari focus auto-zoom.

## Theming

Control light, dark, or system theme via `shell.setTheme("system" | "light" | "dark")` or the `⋯` overflow menu's Theme selector. Chrome tokens (`--dk-shell-*`) stay strictly isolated from document content.
