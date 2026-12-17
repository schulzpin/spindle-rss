# Security

## Reporting a vulnerability

Please report security problems **privately** — do not open a public issue.

Use GitHub's private vulnerability reporting on this repository:
**Security → Report a vulnerability** (Security Advisories). Include the
affected version, the Firefox version, and a minimal reproduction (an exported
feed file or a feed URL that shows the problem).

Best effort: expect an initial reply within a few days.

## Supported versions

Only the latest released version is supported.

## Scope

In scope:

- HTML/script injection through feed content (article body, enclosures, OPML
  or `.smart` imports);
- leakage of feed credentials (stored password, Basic Auth header) through UI,
  exports or logs;
- escapes from the article frame sandbox or from the sanitizer allowlist;
- purely local privilege issues (e.g. an action that only needs a click but is
  triggered by feed content);
- CSP or permission issues in the manifest.

Out of scope:

- issues that require a compromised browser profile or an attacker-controlled
  device;
- problems in third-party libraries that are not reachable through Spindle;
- social engineering, or the optional third-party favicon providers.
