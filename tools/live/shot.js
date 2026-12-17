/**
 * Screenshot an already-open extension page over WebDriver BiDi.
 *
 *   node tools/live/shot.js rss_content.html out.png --port=19222
 *   node tools/live/shot.js options.html out.png --port=19222 --width=1100 --height=900
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { Bidi } = require(path.join(__dirname, "../smoke/bidi"));

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith("--"));
const page = positional[0];
const out = positional[1];
const opt = (name, dflt) => {
    const hit = args.find((a) => a.startsWith("--" + name + "="));
    return hit ? hit.slice(name.length + 3) : dflt;
};

function walk(node, list) {
    list.push(node);
    (node.children || []).forEach((child) => walk(child, list));
    return list;
}

(async () => {
    const port = opt("port", "19222");
    const bidi = new Bidi("ws://127.0.0.1:" + port + "/session");
    await bidi.connect();
    await bidi.send("session.new", {capabilities: {}});
    try {
        const tree = await bidi.send("browsingContext.getTree", {});
        const contexts = walk({children: tree.contexts}, []);
        const target = contexts.find((c) => c.url && c.url.split("#")[0].split("?")[0].endsWith(page));
        let context = target && target.context;
        let url = target && target.url;
        if (!context) {
            // Open it ourselves: web-ext honours --start-url only for the first tab.
            const base = contexts.find((c) => c.url && c.url.startsWith("moz-extension://"));
            if (!base) {
                throw new Error("no extension page open to derive the URL from");
            }
            url = base.url.replace(/[^/]+\.html.*$/, page);
            const created = await bidi.send("browsingContext.create", {type: "tab"});
            context = created.context;
            await bidi.send("browsingContext.navigate", {context, url, wait: "complete"});
            await new Promise((resolve) => setTimeout(resolve, 900));
        }
        await bidi.send("browsingContext.activate", {context}).catch(() => {});
        const hash = opt("hash", "");
        if (hash) {
            await bidi.send("script.evaluate", {
                expression: "location.hash = " + JSON.stringify(hash) + "; location.hash",
                target: {context},
                awaitPromise: true
            }).catch(() => {});
            await new Promise((resolve) => setTimeout(resolve, 600));
        }
        const width = Number(opt("width", "1100"));
        const height = Number(opt("height", "900"));
        await bidi.send("browsingContext.setViewport", {context, viewport: {width, height}}).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 700));
        const shot = await bidi.send("browsingContext.captureScreenshot", {context});
        fs.writeFileSync(out, Buffer.from(shot.data, "base64"));
        console.log(JSON.stringify({ok: true, url, out}));
    } finally {
        await bidi.send("session.end", {}).catch(() => {});
        try {
            bidi.ws.close();
        } catch (error) {
            /* ignore */
        }
    }
})().catch((error) => {
    console.error(String(error && error.message ? error.message : error));
    process.exit(1);
});
