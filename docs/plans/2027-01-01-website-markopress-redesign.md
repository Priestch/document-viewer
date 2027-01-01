# Document Viewer Website & Demos Redesign Plan (MarkoPress)

**Date**: 2027-01-01  
**Status**: Approved  
**Target**: `website/` + `.github/workflows/docs.yaml`

---

## 1. Brand & Positioning

- **Brand Name**: **Document Viewer** (`@document-kits/viewer`)
- **Positioning**: Framework-agnostic **Universal Web Document Viewer** supporting **PDF · EPUB · CBZ · FB2 · MOBI**, with full PDF.js deep capabilities as a core pillar.
- **Language**: English-first.
- **Visual Language**: **Editorial Studio** — warm paper-white light mode (`#fafaf9` / `#ffffff`, hairline `#e4e4e7`, ink `#18181b`, muted `#52525b`, cobalt accent `#345dcc`) + deep graphite dark mode (`#111113` / `#18181b`, hairline `#2c2c31`, ink `#ececef`, muted `#9b9ba6`, accent `#8aa8ff`), paired with crisp monospace technical accents and seamless visual continuity with `@document-kits/shell`.

---

## 2. Technical Architecture & Constraints

- **Framework**: `markopress@^0.8.2` (Rspack / `markopack` SSG main path) + pinned era-paired `@marko/compiler@5.43.6`, `@marko/runtime-tags@6.4.16`, `zod@^4.0.0`.
- **Custom External Theme**: Local path theme at `website/theme/` (`theme: { name: "./theme" }`), adhering strictly to the MarkoPress external theme contract:
  1. `website/theme/package.json` MUST NOT declare an `exports` field.
  2. `website/theme/package.json` MUST declare `markopress` and `@marko/runtime-tags: 6.4.16` in `dependencies`.
  3. `website/theme/marko.json` declares `{ "tags-dir": "./tags" }`.
  4. `mp-layout.marko` renders `<mp-head-entries entries=input.head/>` inside `<head>` and uses `<html-script>` for pre-paint theme resolution and layout scripts.
  5. `mp-page.marko` renders `<mp-content-styles/>` inside `.mp-doc`.
  6. Browser-only `@document-kits/viewer*` modules are NEVER statically imported at the top level of `.marko` files; they are dynamically `import()`-ed inside client `<script>` blocks so Node SSR never touches browser globals.
- **Base Path & SEO Continuity**:
  - `base: "/document-viewer/docs"` (preserves all existing SEO rankings and canonical URLs).
  - Preserves Google Tag Manager (`GTM-N4MC8X9M`), `msvalidate.01`, canonical URLs, `sitemap`, and `robots.txt`.
  - `/document-viewer/demos/` serves a lightweight static redirect to `/document-viewer/docs/playground` (mapping legacy hash routes to `/demos/*`).
  - Existing `demos/` workspace package remains intact as a local dev and smoke harness.

---

## 3. Site Route Map & Interactive Experiences

| Route                                                                                        | Type               | Purpose                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                                                          | Custom Marko Page  | Editorial Hero + Live 5-Format Interactive Reader Stage (auto-loads PDF, switchable PDF/EPUB/CBZ/FB2/MOBI, drag-and-drop local files, Desktop/Mobile 375px toggle, Light/Dark toggle) + Core Pillars + Dual Integration Paths + Capabilities Matrix |
| `/playground`                                                                                | Custom Marko Page  | Full-bleed Universal Reader Studio with 5 sample documents, local file drop/picker, Desktop/Mobile 375px viewport frame, live `Capabilities` & `Location v1` inspector, and copyable Code drawer                                                    |
| `/demos/pdf-studio`                                                                          | Custom Marko Page  | Full `createViewerApp` PDF.js experience (findbar, thumbnails/outline drawer, zoom fit modes, print, properties)                                                                                                                                    |
| `/demos/custom-toolbar`                                                                      | Custom Marko Page  | Headless / custom toolbar integration via `eventBus` + `viewsManager`                                                                                                                                                                               |
| `/demos/multi-instance`                                                                      | Custom Marko Page  | Two isolated `createViewerApp` instances side-by-side (stacked on mobile)                                                                                                                                                                           |
| `/demos/plugins`                                                                             | Custom Marko Page  | `PluginManager` custom annotation layer + multi-instance plugin isolation                                                                                                                                                                           |
| `/get-started`                                                                               | Markdown Guide     | Updated Quick Start covering Drop-in PDF App & Universal Engine + Shell, subpath exports, and v5 asset copying                                                                                                                                      |
| `/guide/*`                                                                                   | Markdown Guides    | `universal-engine`, `pdf-app`, `formats`, `shell-and-mobile`, `plugins`                                                                                                                                                                             |
| `/api`                                                                                       | Markdown Reference | Hand-crafted TypeScript API Reference for `createViewerApp`, `openDocument`, `DocumentEngine`, `CapabilityFlags`, `Location v1`, `createShell`, subpath exports, and `PluginManager`                                                                |
| `/blog/*`, `/learned-knowledge/*`, `/cookbook/*`, `/architecture`, `/pitfalls`, `/resources` | Legacy Markdown    | Preserved at exact original URLs under Deep Dives & Blog                                                                                                                                                                                            |

---

## 4. Phased Implementation Plan

1. **Phase 1 — Scaffold & Asset Pipeline**: Update `website/package.json`, `.gitignore`, `website/theme/` metadata, `website/.markopress/config.ts`, and `website/scripts/prepare-assets.mjs` (copying viewer dist assets, sample fixtures, legacy images, and generating a dedicated ~60–100 KB 6-page illustrated `website/public/samples/comic.cbz` without touching `demos/public/comic.cbz`).
2. **Phase 2 — Editorial Studio Theme**: Implement `mp-layout.marko`, `mp-page.marko`, `mp-sidebar.marko`, `site-header.marko`, and `website/public/studio.css`.
3. **Phase 3 — Interactive Viewer Components & Pages**: Implement `website/src/viewer-bridge.js`, `<hero-reader/>`, `<playground-studio/>`, `pages/index.marko`, `pages/playground.marko`, and `pages/demos/*.marko`.
4. **Phase 4 — Guides, API Reference & Legacy Migration**: Author modern English guides and hand-crafted API reference; migrate all existing VitePress markdown files into `website/content/` preserving URLs; remove VitePress config/files.
5. **Phase 5 — CI/CD & Full Verification**: Update `.github/workflows/docs.yaml` to Node 22 + single-site MarkoPress build + `/demos/` redirect; run `pnpm viewer:build`, `pnpm docs:build`, `pnpm test`, `pnpm pdfjs:smoke`, `pnpm lint`, and Playwright visual checks across desktop and mobile viewports.
