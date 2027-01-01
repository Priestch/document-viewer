# Release Workflow (Changesets + GitHub Actions OIDC)

Automated package releases are driven by **Changesets** (`.github/workflows/release.yml`) using **npm OIDC Trusted Publishing** (`id-token: write`) — no local `npm publish`, passwords, or OTP prompts are needed.

## Publishable Packages

- `@document-kits/viewer` (`packages/document-viewer`)
- `@document-kits/create-viewer` (`packages/create-viewer`)

Internal workspace packages (`@document-kits/engine-core`, `@document-kits/epub-engine`, `@document-kits/shell`, `demos`, `viewer-docs`, `viewer-docs-theme`) are ignored in `.changeset/config.json`.

## Daily Release Flow

1. When making a user-visible change, add a changeset before merging to `main`:
   ```bash
   pnpm exec changeset
   ```
   Commit the generated `.changeset/<slug>.md` file with your PR/commit.
2. When pushed to `main`, `.github/workflows/release.yml` detects pending changesets, runs `pnpm run version` (`changeset version`), and opens/updates a **"chore: release packages"** PR (branch `changeset-release/main`) bumping `package.json` and `CHANGELOG.md`.
3. Merging that Release PR triggers `pnpm run release` on `main`:
   - Rebuilds `@document-kits/viewer` and `@document-kits/create-viewer`
   - Runs `pnpm test`, `epub-engine` tests, and `pnpm pdfjs:smoke`
   - Runs `changeset publish`, pushes package tags (`@document-kits/viewer@X.Y.Z`), and publishes to npm via OIDC.

## Prerelease (`beta` / `alpha`)

```bash
pnpm exec changeset pre enter beta   # enter beta mode
pnpm exec changeset pre exit         # exit back to stable releases
```

## One-Time Setup on npmjs.com & GitHub

1. **npm Trusted Publishers**: On `npmjs.com` → `@document-kits/viewer` and `@document-kits/create-viewer` → **Settings → Trusted Publisher**, add:
   - Repository: `Priestch/document-viewer`
   - Workflow filename: `release.yml`
   - Environment: _(leave empty unless using a GitHub environment)_
2. **GitHub Actions PR permission**: In GitHub repo → **Settings → Actions → General → Workflow permissions**, enable **"Allow GitHub Actions to create and approve pull requests"**.
3. **No token env vars**: A stale `NODE_AUTH_TOKEN` stored under **Settings → Secrets and variables → Actions → Environment variables** (auto-injected into every job) silently overrides OIDC — npm authenticates with the dead token and publish fails with `E404 Not Found` on `PUT .../@document-kits%2fviewer`. Keep that list empty; `release.yml` deliberately omits `registry-url` on `setup-node` so no `.npmrc` `_authToken` wiring is ever generated.

## Fallback Manual Release

The legacy interactive script remains available as `pnpm run release:manual` (`node scripts/release.mjs`).
