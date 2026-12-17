/**
 * Run one expression inside the reader page of an already running Zen/Firefox
 * started by `web-ext run --args=--remote-debugging-port=<port>`.
 *
 *   node tools/live/run-expr.js <expr-file> [--port=19222] [--uuid=<ext-uuid>]
 *
 * Opens moz-extension://<uuid>/rss.html when no reader tab exists yet, waits
 * for `window.app`, prints the expression result as JSON and always ends the
 * BiDi session (a leftover session blocks the next run).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { Bidi } = require(path.join(__dirname, "../smoke/bidi"));

const args = process.argv.slice(2);
const exprFile = args.find((a) => !a.startsWith("--"));
const opt = (name, dflt) => {
    const hit = args.find((a) => a.startsWith("--" + name + "="));
    return hit ? hit.slice(name.length + 3) : dflt;
};
const PORT = opt("port", "19222");
const UUID = opt("uuid", "11111111-2222-4333-8444-555555555555");
const READER_URL = "moz-extension://" + UUID + "/rss.html";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
    const expr = fs.readFileSync(exprFile, "utf8");
    const bidi = new Bidi("ws://127.0.0.1:" + PORT + "/session");
    await bidi.start();

    let reader = await bidi.findReader();
    if (!reader) {
        const tabs = await bidi.contexts();
        const blank = tabs.find((tab) => tab.url.indexOf("about:") === 0);
        if (blank) {
            await bidi.send("browsingContext.navigate", { context: blank.context, url: READER_URL, wait: "none" });
        } else {
            const created = await bidi.send("browsingContext.create", { type: "tab" });
            await bidi.send("browsingContext.navigate", { context: created.context, url: READER_URL, wait: "none" });
        }
        for (let i = 0; i < 40 && !reader; i++) {
            await sleep(1000);
            reader = await bidi.findReader();
        }
    }
    if (!reader) {
        throw new Error("reader tab did not open");
    }
    for (let i = 0; i < 40; i++) {
        const probe = await bidi.evalIn(reader, `!!(window.app && window.bg)`).catch(() => false);
        if (probe === true) {
            break;
        }
        await sleep(1000);
    }
    const result = await bidi.evalIn(reader, expr);
    console.log(typeof result === "string" ? result : JSON.stringify(result));
    await bidi.end();
}

main().catch(async (error) => {
    console.error("live: " + error.message);
    process.exitCode = 1;
    process.exit();
});
