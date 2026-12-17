/**
 * Evaluate one expression in an already-open extension page (any page, not just
 * the reader).
 *
 *   node tools/live/eval-page.js <expr-file> options.html --port=19222
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { Bidi } = require(path.join(__dirname, "../smoke/bidi"));

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith("--"));
const [exprFile, page] = positional;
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
    const expr = fs.readFileSync(exprFile, "utf8");
    const bidi = new Bidi("ws://127.0.0.1:" + opt("port", "19222") + "/session");
    await bidi.start();
    let target = null;
    for (let i = 0; i < 30 && !target; i++) {
        const contexts = walk({children: (await bidi.contexts())}, []);
        target = contexts.find((c) => c.url && c.url.split("?")[0].split("#")[0].endsWith(page));
        if (!target) {
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }
    if (!target) {
        throw new Error("no context for " + page);
    }
    const result = await bidi.evalIn(target, expr);
    console.log(typeof result === "string" ? result : JSON.stringify(result));
    await bidi.end();
})().catch(async (error) => {
    console.error("eval-page: " + error.message);
    process.exitCode = 1;
});
