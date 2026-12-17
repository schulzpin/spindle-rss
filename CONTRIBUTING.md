# Contributing to Spindle

Thanks for wanting to help. This is a small, deliberately boring codebase: a
Manifest V2 WebExtension built with a plain Node script.

## Reporting issues

- Use the issue templates (bug report / feature request).
- For feed-specific problems, include the feed URL or a trimmed snapshot of the
  article that misbehaves — **remove passwords and tokens** before posting.
- For security problems please do **not** open a public issue — see
  [SECURITY.md](SECURITY.md).

## Development setup

```bash
npm install
npm run prepare
npx web-ext run --source-dir dist
```

Node.js 12+ is enough; CI uses Node 20.

## Before you open a pull request

1. `npm run lint` — must be clean.
2. Node tests — all four must print `PASS`:
   ```bash
   node tools/test-article-rebuild.js
   node tools/test-article-removal.js
   node tools/test-feed-floor.js
   node tools/test-existing-update.js
   ```
3. `npm run smoke` — live WebDriver-BiDi run against Firefox (25 checks). It
   needs a Firefox binary and a free port (`SMOKE_PORT=9365 npm run smoke`).
4. New behaviour needs a test. Pure helpers are tested in `tools/test-*.js`;
   UI behaviour that depends on the real DOM belongs in `tools/smoke/checks.js`.

## Conventions

- Code and comments in **English**; UI strings go through `src/scripts/nls/`.
- Keep the sanitizer: anything inserted as article markup must pass through
  `helpers/safeHtml`; do not add `innerHTML` for feed content.
- Do not add telemetry, analytics or remote services. The only allowed network
  traffic is fetching the user's feeds and (optionally, user-enabled) favicon
  providers.
- Do not change the extension id — it identifies the add-on to Firefox and AMO.
- One logical change per pull request; keep the diff small and explain the
  "why" in the description.
- Commit messages: short summary line, then what changed and why.
