# Spindle

A calm RSS reader for Firefox — an unofficial community fork of the archived
[Smart RSS](https://github.com/SmartRSS/Smart-RSS) extension.

Spindle keeps the familiar three-pane reader (feeds → headlines → article) on
the local IndexedDB, adds a calmer, themeable interface, and fixes a number of
data-integrity problems the original still had.

![Spindle reader](assets/screenshots/01-reader-light.png)

> AMO listing is pending — until it is approved, build from source or take the
> zip from a [release](../../releases).

More screenshots: [`assets/screenshots/`](assets/screenshots/) — dark theme,
Settings → Appearance, Import & export and Advanced.

## What's different from Smart RSS

- **Six colour palettes** (light and dark) with a theme manager and a day/night
  toggle in the toolbar, instead of inverting colours.
- **Independent font sizes** for the article, the headline list and the UI.
- **Settings page rebuilt** around a section sidebar with switches instead of
  Yes/No dropdowns; Import & export is a grid of tiles; Advanced holds three
  quiet maintenance rows plus a separate danger zone.
- **Article selection survives feed updates** — refreshing feeds or deleting a
  different article no longer switches the article you are reading.
- **New articles land in the right place** in the list, and the feed floor is
  computed from live articles only (deleted/trashed rows no longer resurrect).
- **No phantom rows**: an Atom `<id>` change updates the stored article in place
  instead of creating a temporary `sourceID: -1` row that used to flash and
  disappear.
- **Trash handling**: cleanup runs every 12 hours instead of every minute; a
  `304 Not Modified` is treated as a successful revalidation, not an error.
- **Updates are persisted**: content/title/unread changes of existing articles
  are saved to IndexedDB instead of being lost on reload.
- **Safer imports**: a malformed `.smart` file is validated before anything is
  cleared, the import transaction is aborted on failure, and OPML feed URLs
  must be `http(s)`.
- **Sturdier reader**: invalid dates, empty article URLs and unknown YouTube
  URL shapes no longer crash the render; the article frame keeps a strict
  sanitizer allowlist.
- **No inline YouTube player**: YouTube enclosures render as a thumbnail that
  links to the watch page — the embed cannot play inside an extension page
  (no HTTP Referer → YouTube Error 153).

## Install

**From a release artifact**: download the latest zip / xpi from
[Releases](../../releases) and load it with `about:debugging` → *This Firefox* →
*Load Temporary Add-on*, or sign it with `web-ext sign`.

**From source**:

```bash
npm install
npm run prepare
npx web-ext run --source-dir dist
```

The extension is Manifest V2 because it relies on a persistent background page
(`runtime.getBackgroundPage`), which MV3 removes.

## Migrating from Smart RSS

Spindle has its **own extension id** (`{cf4dc1b0-b28e-4c3d-b329-8a6dd8134754}`),
so it installs next to Smart RSS — Firefox does not carry the old data over.

1. In Smart RSS open settings → **Import & export** → export a `.smart` backup.
2. In Spindle open the same page and import that file.
3. Login-protected feeds keep working from their stored credentials; the
   backup carries them (URL credentials are stripped on export).

## Development

```bash
npm install                      # dev dependencies
npm run prepare                  # copy src/ → dist/, strip comments
npm run lint                     # eslint src/
node tools/test-article-rebuild.js
node tools/test-article-removal.js
node tools/test-feed-floor.js
node tools/test-existing-update.js
npm run smoke                    # live WebDriver-BiDi smoke run (needs Firefox)
node tools/build-amo.js          # build/spindle-<ver>.zip + -source.zip + checklist
```

- `tools/smoke/README.md` describes what the live smoke run covers and what it
  deliberately does not.
- `src/scripts/nls/*.js` hold the translations; a missing string shows as the
  English text plus `*` (or the key plus `!` when even English is missing).
- UI wording is English; code and comments are English too.
- EditorConfig handles formatting, ESLint handles correctness (see
  `.editorconfig` and `.eslintrc.js`).
- See [BUILD.md](BUILD.md) for the build script in more detail.

## Credits & License

Originally developed for Opera 15+ by **Martin Kadlec** (BS-Harou), later
maintained by **zakius** at [SmartRSS/Smart-RSS](https://github.com/SmartRSS/Smart-RSS).
Spindle is an unofficial fork and is not affiliated with or endorsed by the
original authors — see [NOTICE.md](NOTICE.md).

The code is licensed under the MIT License (see [LICENSE.md](LICENSE.md));
third-party libraries keep their licenses in `src/legal/`.
