/**
 * Smoke run for the reader: builds dist/, starts Firefox with a dedicated
 * profile, drives the extension over WebDriver BiDi and prints a PASS/FAIL
 * table. Never touches the profile you use day to day.
 *
 *   npm run smoke
 *   FIREFOX=/usr/bin/firefox SMOKE_PORT=9222 SMOKE_VERBOSE=1 npm run smoke
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { Bidi } = require("./bidi");
const buildChecks = require("./checks");

const ROOT = path.resolve(__dirname, "../..");
const PROFILE = path.join(__dirname, ".profile");
const FIREFOX = process.env.FIREFOX || "/usr/bin/firefox";
const PORT = Number(process.env.SMOKE_PORT || 9222);
const FEEDS = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/feeds.json"), "utf8"));

// A temporary add-on gets a random uuid per install, so moz-extension://<uuid>
// is only stable if we pin the mapping ourselves. Firefox reads this pref from
// user.js at every start.
const EXT_UUID = "11111111-2222-4333-8444-555555555555";

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
const EXT_ID =
    (manifest.browser_specific_settings && manifest.browser_specific_settings.gecko && manifest.browser_specific_settings.gecko.id) ||
    (manifest.applications && manifest.applications.gecko && manifest.applications.gecko.id) ||
    "{cf4dc1b0-b28e-4c3d-b329-8a6dd8134754}";
const START_URL = "moz-extension://" + EXT_UUID + "/rss.html";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => process.stdout.write(message + "\n");

function prepareProfile() {
    fs.mkdirSync(PROFILE, { recursive: true });
    const mapping = JSON.stringify({ [EXT_ID]: EXT_UUID });
    fs.writeFileSync(
        path.join(PROFILE, "user.js"),
        'user_pref("extensions.webextensions.uuids", ' + JSON.stringify(mapping) + ");\n"
    );
}

function webExtBinary() {
    const local = path.join(ROOT, "node_modules/.bin/web-ext");
    if (fs.existsSync(local)) {
        return { command: local, args: [] };
    }
    return { command: "npx", args: ["--yes", "web-ext"] };
}

function launch() {
    const binary = webExtBinary();
    const args = binary.args.concat([
        "run",
        "--source-dir",
        "dist",
        "--firefox",
        FIREFOX,
        "--firefox-profile",
        PROFILE,
        "--no-reload",
        "--no-input",
        "--keep-profile-changes",
        "--start-url",
        START_URL,
        "--args=--remote-debugging-port=" + PORT
    ]);
    const child = spawn(binary.command, args, {
        cwd: ROOT,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: Object.assign({}, process.env, { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" })
    });
    child.stdout.on("data", (chunk) => process.env.SMOKE_VERBOSE && process.stdout.write("  web-ext: " + chunk));
    child.stderr.on("data", (chunk) => process.env.SMOKE_VERBOSE && process.stderr.write("  web-ext: " + chunk));
    return child;
}

function stop(child) {
    if (!child || child.killed) {
        return;
    }
    try {
        process.kill(-child.pid, "SIGTERM");
    } catch (e) {
        try {
            child.kill("SIGTERM");
        } catch (error) {
            /* already gone */
        }
    }
}

async function main() {
    log("smoke: building dist/");
    const build = spawnSync("npm", ["run", "prepare"], { cwd: ROOT, encoding: "utf8" });
    if (build.status !== 0) {
        log((build.stdout || "") + (build.stderr || ""));
        throw new Error("npm run prepare exited with code " + build.status);
    }

    if (process.env.SMOKE_KEEP_PROFILE !== "1") {
        fs.rmSync(PROFILE, { recursive: true, force: true });
    }
    prepareProfile();
    log("smoke: " + START_URL);
    const child = launch();

    const bidi = new Bidi("ws://127.0.0.1:" + PORT + "/session");
    let reader = null;
    let coldStart = true;
    const started = Date.now();
    while (!reader && Date.now() - started < 60000) {
        try {
            if (!bidi.ws) {
                await bidi.start();
            }
            reader = await bidi.findReader();
            if (!reader) {
                await sleep(1000);
            }
        } catch (error) {
            await sleep(1500);
        }
    }
    if (!reader) {
        // --start-url (and a tab opened right after launch) lands before the
        // temporary add-on is registered, so the URL 404s. Keep retrying until
        // the extension answers - which means the cold start itself is not
        // exercised, and the check reports that.
        coldStart = false;
        log("smoke: opening the tab manually (--start-url did not work)");
        const deadline = Date.now() + 45000;
        while (!reader && Date.now() < deadline) {
            try {
                const tabs = await bidi.contexts();
                const blank = tabs.find((context) => context.url.indexOf("about:") === 0);
                if (blank) {
                    await bidi.send("browsingContext.navigate", { context: blank.context, url: START_URL, wait: "none" });
                } else {
                    await bidi.send("browsingContext.create", { type: "tab", url: START_URL });
                }
            } catch (error) {
                /* extension not ready yet */
            }
            await sleep(3000);
            reader = await bidi.findReader();
        }
    }
    if (!reader) {
        stop(child);
        throw new Error("reader tab did not appear");
    }

    const ready = await require("./checks").waitFor(bidi, reader, `JSON.stringify({ ok: !!window.app })`, 40000);

    const checks = buildChecks({
        bidi,
        reader,
        feeds: FEEDS,
        startUrl: START_URL,
        coldStart,
        getReader: () => bidi.findReader(),
        resetReader: async () => {
            // browsingContext.create ignores `url` in this Firefox build: it
            // opens a blank tab and the navigation has to be a second call.
            const created = await bidi.send("browsingContext.create", { type: "tab" });
            await bidi.send("browsingContext.navigate", { context: created.context, url: START_URL, wait: "none" });
            for (let i = 0; i < 40; i++) {
                await sleep(1000);
                const probe = await bidi
                    .evalIn(created.context, `JSON.stringify({ ok: !!window.app && !!document.getElementById("articles") })`)
                    .catch(() => null);
                if (probe && probe.ok) {
                    return created;
                }
            }
            throw new Error("reader tab failed to open after reload");
        },
        reloadReader: async () => {
            const context = await bidi.findReader();
            if (!context) {
                throw new Error("reader tab disappeared before reload");
            }
            await bidi.reload(context);
            // The context id survives the reload, but the document is new: wait
            // for a page that actually runs the app before the next check.
            for (let i = 0; i < 30; i++) {
                await sleep(1000);
                const fresh = await bidi.findReader();
                if (!fresh) {
                    continue;
                }
                const probe = await bidi
                    .evalIn(fresh, `JSON.stringify({ ok: !!window.app && !!document.getElementById("articles") })`)
                    .catch(() => null);
                if (probe && probe.ok) {
                    return;
                }
            }
            throw new Error("reader did not recover after reload");
        }
    });

    const results = [];
    for (const check of checks) {
        let outcome = { ok: false, detail: "not run" };
        try {
            outcome = await check.run();
        } catch (error) {
            outcome = { ok: false, detail: "check error: " + error.message };
        }
        results.push({ name: check.name, ok: !!outcome.ok, skipped: !!outcome.skipped });
        if (process.env.SMOKE_DEBUG) {
            const tabs = await bidi.contexts().catch(() => []);
            log("    tabs: " + JSON.stringify(tabs.map((tab) => tab.url.slice(-46))));
            log("    events: " + JSON.stringify((bidi.events || []).slice(-6)));
            bidi.events.length = 0;
        }
        const mark = outcome.skipped ? "SKIP" : outcome.ok ? "PASS" : "FAIL";
        log(`  ${mark}  ${check.name}${outcome.detail ? " - " + outcome.detail : ""}`);
    }

    try {
        await bidi.end();
    } catch (error) {
        /* ignore */
    }
    stop(child);

    const failed = results.filter((result) => !result.ok && !result.skipped);
    const skipped = results.filter((result) => result.skipped);
    const allowSkip = process.env.SMOKE_ALLOW_SKIP === "1";
    if (!ready || !ready.ok) {
        log("smoke: reader did not come up in 40 s");
    }
    log("");
    log(`smoke: ${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped`);
    if (skipped.length && !allowSkip) {
        log("smoke: skipped checks count as failures (SMOKE_ALLOW_SKIP=1 to allow)");
    }
    const hardFailures = failed.length + (allowSkip ? 0 : skipped.length);
    process.exit(hardFailures === 0 ? 0 : 1);
}

main().catch((error) => {
    log("smoke: " + error.message);
    process.exit(2);
});
