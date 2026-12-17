#!/usr/bin/env node
/**
 * Builds the AMO submission package for Spindle.
 *
 * Result:
 *   build/spindle-<version>.zip        — the add-on (AMO accepts .zip/.xpi)
 *   build/spindle-<version>-source.zip — source archive for reviewers
 *   build/AMO-SUBMISSION.md            — checklist and reviewer text
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const BUILD = path.join(ROOT, "build");
const STAGE = path.join(BUILD, "amo");

const AMO_ID = "{cf4dc1b0-b28e-4c3d-b329-8a6dd8134754}";
const AMO_NAME = "Spindle";
// data_collection_permissions: desktop from 140, Android from 142. 142 keeps
// the AMO validator quiet about Android, which we do not claim to support.
const MIN_VERSION = "142.0";

function rmrf(target) {
    fs.rmSync(target, { recursive: true, force: true });
}

function main() {
    if (!fs.existsSync(DIST)) {
        console.error("dist/ is missing — run `npm run prepare` first");
        process.exit(1);
    }

    rmrf(BUILD);
    fs.mkdirSync(STAGE, { recursive: true });
    fs.cpSync(DIST, STAGE, { recursive: true });

    const manifestPath = path.join(STAGE, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const gecko = manifest.browser_specific_settings.gecko;

    gecko.id = AMO_ID;
    gecko.strict_min_version = MIN_VERSION;
    // Honest default: no telemetry, nothing leaves the browser. Optional
    // favicon providers are user-initiated and described in the notes below.
    gecko.data_collection_permissions = { required: ["none"] };
    manifest.name = AMO_NAME;

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 4) + "\n", "utf8");
    const version = manifest.version;
    console.log(`id: ${AMO_ID}, version: ${version}, name: ${AMO_NAME}`);

    const xpi = path.join(BUILD, `spindle-${version}.zip`);
    execFileSync("zip", ["-qr", xpi, "."], { cwd: STAGE });
    console.log("add-on:", path.relative(ROOT, xpi));

    const source = path.join(BUILD, `spindle-${version}-source.zip`);
    execFileSync(
        "zip",
        [
            "-qr", source,
            "src", "build.js", "package.json", "README.md", "BUILD.md", "LICENSE.md", "NOTICE.md", "tools",
            "-x", "tools/smoke/.profile/*", "node_modules/*", "dist/*", "build/*",
        ],
        { cwd: ROOT }
    );
    console.log("source:", path.relative(ROOT, source));

    const notes = `# AMO submission (listed)

Packages: \`build/spindle-${version}.zip\` and \`build/spindle-${version}-source.zip\`.

## Steps in the Developer Hub

1. \`Submit a New Add-on\` → **Listed on AMO**.
2. Upload: \`spindle-${version}.zip\`.
3. Platforms: **Firefox on Desktop**. Android is not claimed.
4. Source code: **Yes** — attach \`spindle-${version}-source.zip\`
   (minified third-party libraries live in the package).
5. Name: **${AMO_NAME}** · Summary and Description — see below.
6. License: **MIT** (same as LICENSE.md; original code © Martin Kadlec).
7. Privacy policy: not required; no data is sent anywhere.
8. Notes for Reviewers — text below.
9. Download the signed copy once approved.

## Summary (one line)

A calm RSS reader (unofficial fork of Smart RSS) with themes, resizable fonts and a redesigned settings page.

## Description

Spindle is an unofficial, community-maintained fork of the archived Smart RSS
reader (github.com/SmartRSS/Smart-RSS, originally created by Martin Kadlec and
later maintained by zakius). It keeps the familiar three-pane RSS
reader and adds six colour palettes (light and dark), independent font sizes
for the article, the headline list and the interface, a settings page rebuilt
around a section sidebar with switches instead of Yes/No dropdowns, and a
number of data-integrity and UI fixes (article selection survives feed updates,
cleaner trash handling, safer imports, YouTube covers are plain links to
YouTube).

No telemetry, no analytics, no remote services: the only network traffic is
fetching the feeds the user subscribes to, plus optional favicon lookups the
user can turn off in Settings → Feeds & updates.

## Notes for Reviewers

- This is an unofficial fork of the archived Smart RSS (upstream repository:
  github.com/SmartRSS/Smart-RSS, id \`smart-rss@mozilla.firefox\`). The add-on id
  here is new: the upstream id belongs to the original listing. Attribution to
  the original authors is in NOTICE.md and the README.
- Source code is attached; build with \`npm install && npm run prepare\`, output in \`dist/\`.
  Minified third-party libraries live in \`src/scripts/libs/\` (jQuery, RequireJS,
  Backbone and friends, unchanged upstream copies; licenses in \`src/legal/\`).
- Default configuration performs no third-party requests: favicons are parsed locally.
  Settings → Feeds & updates lets a user switch favicon parsing to Google or
  DuckDuckGo; that request carries only the feed's domain and is user-initiated.
- No telemetry and no remote configuration. Article content is sanitised before it is
  inserted into the reader frame (tag/attribute allowlist, URL scheme validation).
- Manifest V2 is kept because the add-on relies on a persistent background page
  (\`runtime.getBackgroundPage\`), which MV3 removes.

- About the validator warnings on \`createRange().createContextualFragment\`: 16 of them
  parse static HTML templates loaded through RequireJS (\`text!templates/*.html\`), which
  never carry feed data. The two in \`FeedLoader\` parse feed content only to compare an
  incoming article with the stored one - the result is never inserted into a document.
  Everything that reaches the DOM as article markup goes through \`helpers/safeHtml\`: an
  allowlist of tags and attributes, URL scheme validation for \`href\`/\`src\`/\`srcset\`/
  \`poster\`, and \`svg\`/\`math\` dropped whole. The article frame also carries
  \`sandbox="allow-same-origin allow-popups"\` as a second layer, and the user's custom CSS
  is applied as \`textContent\` on a \`<style>\` element, not as HTML.
`;
    fs.writeFileSync(path.join(BUILD, "AMO-SUBMISSION.md"), notes, "utf8");
    console.log("checklist:", "build/AMO-SUBMISSION.md");
}

main();
