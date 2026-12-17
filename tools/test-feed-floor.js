/**
 * Feed floor: how far back a feed may deliver before its entries are
 * discarded as "older than anything we already have".
 *
 *   node tools/test-feed-floor.js
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
    path.join(__dirname, "../src/scripts/bgprocess/modules/feedFloor.js"),
    "utf8"
);

let computeFloor = null;
vm.runInNewContext(source, {
    define: (deps, factory) => {
        computeFloor = factory();
    }
});
assert.strictEqual(typeof computeFloor, "function", "feedFloor must export a function");

const item = (date, emptyDate = false) => ({get: (key) => (key === "date" ? date : key === "emptyDate" ? emptyDate : undefined)});
const day = 86400000;
const NOW = 1700000000000;

const cases = [
    {
        name: "no articles at all and no history: floor is 0 (whole feed is new)",
        run: () => computeFloor([], 0),
        expect: 0
    },
    {
        name: "all articles in the trash: falls back to the newest date ever seen",
        run: () => computeFloor([], NOW),
        expect: NOW
    },
    {
        name: "live articles: the oldest one is the floor",
        run: () => computeFloor([item(NOW), item(NOW - 3 * day), item(NOW - day)], 0),
        expect: NOW - 3 * day
    },
    {
        name: "articles without a real date are ignored, they only inflate the floor",
        run: () => computeFloor([item(NOW - 5 * day), item(NOW, true)], NOW),
        expect: NOW - 5 * day
    },
    {
        name: "a date of 0 is skipped instead of pinning the floor at 0",
        run: () => computeFloor([item(0), item(NOW - 2 * day)], NOW),
        expect: NOW - 2 * day
    },
    {
        name: "only dateless articles: history decides",
        run: () => computeFloor([item(NOW, true)], NOW - 10 * day),
        expect: NOW - 10 * day
    },
    {
        name: "undefined lastArticle is treated as unknown",
        run: () => computeFloor([], undefined),
        expect: 0
    }
];

let failed = 0;
cases.forEach((testCase) => {
    try {
        const actual = testCase.run();
        assert.strictEqual(actual, testCase.expect);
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
console.log(`\nPASS: feed floor (${cases.length} cases)`);
