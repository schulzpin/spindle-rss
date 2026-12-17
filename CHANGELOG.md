# Changelog

All notable changes to Spindle (formerly Smart RSS Fork) are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
from **0.1.0** Spindle uses its own versioning. Entries from 2.26.17 down to
2.26.5 are the fork's history while it still carried the upstream numbers.

## [0.1.0] — 2026-12-16

### Added
- First Spindle release: README, NOTICE, CHANGELOG, CONTRIBUTING, PRIVACY,
  SECURITY and issue templates.
- New icon: classic RSS dot with two quarter arcs and a spindle shaft in place
  of the diagonal (toolbar colours, loading animation frames).

### Changed
- The fork is now **Spindle**: new add-on name, description and toolbar title,
  own extension id (`{cf4dc1b0-b28e-4c3d-b329-8a6dd8134754}`), own package
  names (`spindle-<version>.zip`), English AMO submission notes, MIT license
  stated consistently.
- Versioning restarts at 0.1.0 (fresh add-on id, fresh AMO listing).

## [2.26.17] — 2026-12-16

### Fixed
- YouTube cover: localized `aria-label`, removed a no-op `tabindex` call, the
  summary link is now selected explicitly (so a markup reorder cannot overwrite
  the cover link).

## [2.26.16] — 2026-12-16

### Changed
- YouTube enclosures are a thumbnail link to the YouTube watch page instead of an
  in-app embed: an extension page cannot give YouTube a valid HTTP Referer
  (Error 153), and the embed would be inert inside the reader anyway.
- CSP `frame-src` narrowed to `'self'` (no external frames remain).

## [2.26.15] — 2026-12-16

### Fixed
- Download failures after a synchronous throw before the worker slot was booked
  no longer stall the update queue.
- `source.count`/`countAll` are refreshed after auto-removal instead of being
  overwritten with stale values.
- One malformed feed entry no longer drops the rest of the feed silently.
- An asynchronous import abort (quota, clear error) is reported instead of a
  false "finished".
- OPML import deduplicates same-title folders created in one import.
- `markAsDeleted` on a live pinned item updates the pinned counters again;
  a search-hidden pivot cannot anchor a shift selection.
- Content view: null enclosure guard; ResizeObserver and document listeners are
  not leaked per render.

## [2.26.14] — 2026-12-16

### Fixed
- Pinned unread counter follows mark-as-read, trash and delete; folder counters
  ignore the root id `"0"`; `badgeMode: sources` is no longer overwritten.
- Listener contexts and `detachPage` on the options page prevent leaked handlers.
- Custom notification sounds stored as `data:` URLs are allowed by CSP.
- `clear settings/data` wait for IndexedDB before reloading.

## [2.26.13] — 2026-12-16

### Fixed
- A 2xx response whose processing throws is no longer booked as a failed fetch.
- Unknown YouTube URL shapes fall back to a plain link enclosure.
- OPML import creates folders only after validating children and title; an empty
  import says "No feeds found".

## [2.26.12] — 2026-12-16

### Fixed
- Feed update no longer stalls when an exception escapes reading an entry.
- Favicon lookup: setting key typo fixed, both external providers return arrays,
  `data:` favicons return the expected shape, missing content-type is handled,
  large images are converted in chunks.
- Reader: articles without URL, invalid dates and unknown YouTube shapes no
  longer crash rendering; properties of an empty folder open without error.
- OPML import validates the XML, the URL scheme and missing attributes.

## [2.26.11] — 2026-12-16

### Fixed
- `.smart` import validates the file shape and aborts the transaction on failure
  instead of wiping the stores; no false "finished" after an abort.
- "Refetch" keeps pinned and trashed articles and recomputes counters.
- "Mark all as read" in Pinned/Trash marks only the visible filter instead of
  every article in every feed.
- Content/unread updates of existing articles are saved to IndexedDB; pinned
  articles no longer lower the feed floor.

## [2.26.10] — 2026-12-16

### Changed
- Advanced section redesigned: three quiet maintenance rows and a separate
  danger zone; clearer button names for screen readers.

## [2.26.9] — 2026-12-15

### Fixed
- Updating an existing article after an Atom `<id>` change edits it in place
  instead of creating a temporary phantom row that flashed and vanished.
- An article in the trash is never re-created by an update.

## [2.26.8] — 2026-12-14

### Fixed
- New articles are inserted at their sorted position (anchor on any positive
  comparison, new date groups included).
- The feed floor is computed from live articles only, so deleted or trashed rows
  no longer pull old articles back in.

## [2.26.6] — 2026-12-13

### Fixed
- Refreshing feeds and deleting other articles no longer move the reader to a
  different article.
- Trash cleanup runs every 12 hours (plus once at startup) instead of every
  minute.
- `304 Not Modified` is a successful revalidation, not a broken feed.

## [2.26.5] — 2026-12-12

### Fixed
- Article selection and keyboard navigation skip search-hidden rows; deleting a
  foreign article keeps the reading pane where it was.

## Earlier fork work (2.26.0 – 2.26.4)

- Six colour themes with a theme manager and light/dark switch.
- Settings page rebuilt: section sidebar, switches, Import & export tiles,
  Advanced panel, search across settings.
- Independent font sizes for article, list and UI; spacing fixes for article
  paragraphs.
- Vector icons for toolbar, menus and list markers; vector moon/sun toggle.
- Accessibility: document language, list roles, keyboard pin, live counters.
- ID collision detection instead of silently losing an article.
