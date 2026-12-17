# Smoke run

A live check of the extension: builds `dist/`, starts Firefox with a separate
profile `tools/smoke/.profile` (your own profile is never touched), runs the
scenarios over WebDriver BiDi and prints a PASS/FAIL table.

```bash
npm run smoke                        # full run, ~2-3 min
SMOKE_DEBUG=1 npm run smoke          # plus tabs and events after every check
SMOKE_VERBOSE=1 npm run smoke        # plus web-ext output
SMOKE_KEEP_PROFILE=1 npm run smoke   # keep the profile between runs
SMOKE_ALLOW_SKIP=1 npm run smoke     # do not count a SKIP as a failure
FIREFOX=/usr/bin/firefox SMOKE_PORT=9223 npm run smoke
```

Exit code: `0` — everything passed, `1` — there is a FAIL **or a SKIP**,
`2` — the run did not start (the tab did not open, no browser).

## What is checked

| Check | Essence | Will it fail on broken code |
|---|---|---|
| cold start | first load without a reload: `app.start` ran, no banner, `body.loading` removed, lists mounted (`#feed-list`.view, `#article-list`.view) | yes; if the tab had to be opened manually it fails instead of skipping |
| CSP collector | installed in the reader and in settings before the first checks | — |
| feeds | import of three feeds (including a source with `user:secret@` and a title with `& < > "`), download, feed selection, rows in the list | yes: without articles or with a stuck `loading` it fails |
| article | selection via `articleList.select`, content in the iframe, `<script>` in content = 0, broken images 0, `body.loading` removed | yes |
| date groups | 12 dates including Jan 1, Dec 31, last month and a year boundary — keys are unique | yes |
| sanitizer | payload probes (`script`, `on*`, `javascript:`, `iframe`, `form`, `style url()`) plus a static check that `contentView.js` calls `safeHtml.sanitizeHtml` | yes: removing the call from the view breaks the check |
| export | `.smart` without `username`/`password` and without `user:secret@`, special characters in the title intact; OPML: `&amp;` exactly once, neither `&amp;amp;` nor raw `&`; settings are exported too | yes: the fixtures deliberately contain credentials and `& < >` |
| CSP | no `securitypolicyviolation` in the reader or in settings, and a remote image really loads (`img-src`) | yes |
| localization | `ru` has every `en` key and no extra ones; other locales are partial and reported for reference | yes |
| console | no `Uncaught`/`TypeError`/`ReferenceError`/`can't access property`; network noise filtered out | yes |
| auto-cleanup | settings 60/30 days, `version >= 2`, `removeOldItems` calls `item.trash()` (not `markAsDeleted`), skips already deleted, the v2 migration is in place | yes: going back to hard delete breaks the check |
| accessibility | `lang` matches the setting, `#feed-list`/`#article-list` = `listbox` (articles have `aria-multiselectable`), every row is `role=option`, exactly one selected (`aria-selected`), pin is `button`/`tabindex=0`/`aria-pressed`, counters have `aria-live` | yes |
| id collision | `modules/IdCollision` tells another feed's item from its own, logs exactly one message per pair, and the parser loop really calls it (static check) | yes |

## What the test does NOT cover

- The article iframe (`rss_content.html`) has no scripts, so there can be no
  listener there: a blocked resource shows up as a broken image — the article
  check and the `img-src` probe catch that. Violations during the very first
  loads (before the collector is installed) are not observed.
- The notification sound (`data:` URL) and the import Worker are checked only
  by the presence of CSP directives, not by a run. The YouTube enclosure is a
  cover link now (no external frames in the CSP) — the smoke run does not cover it.
- Clicks are synthetic (`dispatchEvent`/`select`): trusted browser clicks and
  following links are not reproduced.
- The network is needed for the feeds; without it the feed check becomes SKIP
  and the run exits with code 1.
- Deleting old articles at runtime is not exercised: `FeedLoader` lives only in
  the background, and Firefox throttles background tab timers to one call per
  minute. The real settings, the migration marker and the shape of the code
  that deletes are checked instead.

## Technical details

The first run takes longer: the profile is recreated on every run (`SMOKE_KEEP_PROFILE=1`
turns that off). The extension uuid is pinned through `user.js` — a temporary
add-on gets a random one, and otherwise `moz-extension://<uuid>` cannot be opened.
`browsingContext.create` in this Firefox build ignores `url`, so the tab is
opened with a navigation in a second call.
