# Privacy

Spindle stores everything locally and sends no telemetry. There are no
accounts, no analytics and no remote configuration.

## What stays on your computer

- Feeds, folders and articles (including their content and read/unread state) —
  in the browser's IndexedDB for the extension's origin.
- Settings, including feed credentials (login/password are stored obfuscated for
  the subscription you entered).
- Backups (`.smart`, OPML) are files you export and keep yourself. Exported
  backups strip URL credentials and export passwords.

## What goes over the network

- **Feeds you subscribe to** — the extension requests their URL, optionally with
  Basic Auth credentials from the feed settings. Optional "proxy through
  Feedly" sends the feed URL to Feedly (off by default).
- **Feed discovery** — when enabled ("detect feeds"), the content script reads
  the current page's `<link rel="alternate">` tags to find feed links; nothing
  is sent anywhere.
- **Favicons** — parsed locally from the feed's own site by default. In
  Settings → Feeds & updates you can switch to Google or DuckDuckGo favicon
  services; then the feed's domain is sent to that provider. This is optional
  and user-initiated.
- **YouTube covers** — thumbnails are loaded from `i.ytimg.com` when an article
  has a YouTube enclosure.

Nothing is sent to the author of Spindle.

## Permissions

| Permission | Why |
|---|---|
| Access to all sites (`<all_urls>`) | Fetch feeds from any domain; detect feeds on the open page; parse favicons locally |
| Unlimited storage | Keep feed history in IndexedDB |
| Tabs | Find or open the existing reader tab when clicking the toolbar button; open links in a new tab |
| Alarms | Periodic feed updates and trash cleanup |
| Context menus | Feed context menu and page "subscribe" entries |
| Notifications | Optional "new articles" desktop notification |
