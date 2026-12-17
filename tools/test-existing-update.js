/**
 * Update payload for an article that already exists in the store.
 *
 *   node tools/test-existing-update.js
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
    path.join(__dirname, "../src/scripts/bgprocess/modules/existingUpdate.js"),
    "utf8"
);

let buildExistingUpdate = null;
vm.runInNewContext(source, {
    define: (deps, factory) => {
        buildExistingUpdate = factory();
    }
});
assert.strictEqual(typeof buildExistingUpdate, "function", "existingUpdate must export a function");

const stored = (attrs) => ({id: attrs.id, get: (key) => attrs[key]});
const incoming = (attrs) => Object.assign({id: "yt:video:fresh", content: "", title: "", date: 0, author: "", enclosure: []}, attrs);

const legacy = stored({id: "https://example.com/a42", sourceID: "src-42", trashed: false, unread: false, visited: true});

const base = buildExistingUpdate(incoming({id: "yt:video:fresh", content: "<p>new</p>", title: "T", date: 500}), legacy);

const cases = [
    {
        name: "payload keeps the stored id, not the freshly parsed one",
        run: () => [base.id, base.id !== "yt:video:fresh"],
        expect: ["https://example.com/a42", true]
    },
    {
        name: "payload carries the stored source id",
        run: () => base.sourceID,
        expect: "src-42"
    },
    {
        name: "content and title come from the incoming article",
        run: () => [base.content, base.title, base.date],
        expect: ["<p>new</p>", "T", 500]
    },
    {
        name: "an updated live article becomes unread again",
        run: () => [base.unread, base.visited],
        expect: [true, false]
    },
    {
        name: "an article in the trash is not updated at all",
        run: () => {
            const trashed = stored({id: "trash-1", sourceID: "src-42", trashed: true, unread: false, visited: true});
            return buildExistingUpdate(incoming({content: "<p>c</p>"}), trashed);
        },
        expect: null
    },
    {
        name: "payload is keyed by the stored id, so two feed entries collapse",
        run: () => {
            const first = buildExistingUpdate(incoming({title: "A"}), legacy);
            const second = buildExistingUpdate(incoming({title: "B"}), legacy);
            return first.id === second.id && first.id === legacy.id;
        },
        expect: true
    },
    {
        name: "the last entry of the same stored row wins",
        run: () => {
            const queue = new Map();
            [["A", 1], ["B", 2]].forEach(([title, date]) => {
                const payload = buildExistingUpdate(incoming({title: title, date: date}), legacy);
                queue.set(payload.id, payload);
            });
            return [...queue.values()].map((payload) => payload.title);
        },
        expect: ["B"]
    }
];

let failed = 0;
cases.forEach((testCase) => {
    try {
        assert.deepStrictEqual(testCase.run(), testCase.expect);
        console.log("ok   " + testCase.name);
    } catch (error) {
        failed++;
        console.log("FAIL " + testCase.name);
        console.log("     " + error.message);
    }
});

if (failed) {
    console.log(`\n${failed} of ${cases.length} failed`);
    process.exit(1);
}
console.log(`\nPASS: existing article update (${cases.length} cases)`);
