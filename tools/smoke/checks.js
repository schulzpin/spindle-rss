/**
 * Assertions of the smoke run. Every check returns
 *   { name, ok, skipped, detail }
 * and re-resolves the reader context itself, because a lost context must not
 * look like a broken feature.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");

/** Installed right after start, so violations during the whole run are caught. */
const INSTALL_CSP_COLLECTOR = `(() => {
    window.__csp = window.__csp || [];
    if (window.__cspHook) { return JSON.stringify({ installed: false }); }
    window.__cspHook = true;
    document.addEventListener("securitypolicyviolation", (e) => {
        window.__csp.push({ directive: e.violatedDirective, blocked: (e.blockedURI || "").slice(0, 60) });
    });
    return JSON.stringify({ installed: true });
})()`;

function parseLocale(file) {
    const strings = {};
    const text = fs.readFileSync(file, "utf8");
    const re = /^\s*([A-Za-z_0-9]+)\s*:\s*(["'])((?:(?!\2).)*)\2\s*,?\s*$/gm;
    let match;
    while ((match = re.exec(text))) {
        strings[match[1]] = match[3];
    }
    return strings;
}

function readLocales() {
    const dir = path.join(ROOT, "src/scripts/nls");
    return fs
        .readdirSync(dir)
        .filter((name) => name.endsWith(".js"))
        .map((name) => ({ name: name.replace(".js", ""), strings: parseLocale(path.join(dir, name)) }));
}

async function waitFor(bidi, context, expression, timeoutMs = 30000, intervalMs = 500) {
    const started = Date.now();
    let last = null;
    while (Date.now() - started < timeoutMs) {
        last = await bidi.evalIn(context, expression);
        if (last && last.ok) {
            return last;
        }
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    return last || { ok: false, reason: "timeout" };
}

module.exports = function buildChecks(env) {
    const { bidi, feeds } = env;
    const checks = [];
    const add = (name, run) => checks.push({ name, run });

    const reader = async () => {
        const context = await env.getReader();
        if (!context) {
            throw new Error("reader tab not found");
        }
        return context;
    };

    add("cold start: reader came up on first load", async () => {
        if (env.coldStart === false) {
            // Not a skip: with a pinned uuid --start-url works, so a manual tab
            // means the cold-start path was never exercised and the run must not
            // report green on it.
            return { ok: false, detail: "the tab had to be opened manually - cold start not verified" };
        }
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `JSON.stringify({
                hasApp: !!window.app,
                startIsFunction: typeof (window.app && window.app.start) === "function",
                banner: (document.querySelector(".startup-error") || {}).textContent || null,
                loadingClass: document.body.classList.contains("loading"),
                feedListMounted: !!(document.getElementById("feed-list") || {}).view,
                feedsPaneChildren: document.querySelectorAll("#feeds > *").length
            })`
        );
        const ok =
            state &&
            state.hasApp &&
            state.startIsFunction &&
            !state.banner &&
            state.loadingClass === false &&
            state.feedListMounted &&
            state.feedsPaneChildren > 0;
        return { ok, detail: ok ? "app.start() once, panes mounted" : JSON.stringify(state) };
    });

    add("CSP: violation collector installed", async () => {
        const context = await reader();
        await bidi.evalIn(context, INSTALL_CSP_COLLECTOR);
        const res = await bidi.evalIn(context, `JSON.stringify({ hook: !!window.__cspHook })`);
        return { ok: !!(res && res.hook), detail: "securitypolicyviolation is listened to" };
    });

    add("feeds: import and download", async () => {
        let context = await reader();
        const result = await bidi.evalIn(
            context,
            `(async () => {
                for (const source of bg.sources.toArray()) { source.destroy(); }
                await new Promise((resolve) => setTimeout(resolve, 300));
                for (const feed of ${JSON.stringify(feeds)}) {
                    bg.sources.create({ title: feed.title, url: feed.url, updateEvery: 1440, folderID: 0, base: feed.url });
                }
                const started = Date.now();
                while (Date.now() - started < 90000) {
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                    if (!bg.loader.loading && bg.loader.sourcesLoading.length === 0 && bg.items.length > 0) { break; }
                }
                return JSON.stringify({
                    sources: bg.sources.length,
                    items: bg.items.length,
                    loading: !!bg.loader.loading,
                    statuses: bg.sources.map((s) => [s.get("title"), s.get("lastStatus"), bg.items.where({ sourceID: s.get("id") }).length])
                });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        const alive = (result.statuses || []).filter((row) => row[1] === 200 || row[1] === 304).length;
        if (alive === 0) {
            return { ok: false, skipped: true, detail: "no feed answered 200 or 304 - looks like there is no network" };
        }
        // No reload: the reader's views are subscribed to the background
        // collections, so a new feed shows up live. Reloading here used to drag
        // the tab into an article page and break every following check.
        const selected = await bidi.evalIn(
            context,
            `(async () => {
                const list = document.querySelector("#feed-list").view;
                const row = document.querySelector("#feeds .source");
                if (!list || !list.select || !row || !row.view) { return JSON.stringify({ clicked: false, why: "no select api" }); }
                // Programmatic selection: the row is a link, and a synthetic
                // click follows it out of the reader.
                list.select(row.view, {}, true);
                return JSON.stringify({ clicked: true });
            })()`
        );
        const rendered = await waitFor(
            bidi,
            context,
            `JSON.stringify({ ok: document.querySelectorAll(".articles-list-item").length > 0, rows: document.querySelectorAll(".articles-list-item").length })`,
            20000
        );
        const ok = result.sources === feeds.length && result.items > 0 && !result.loading && !!(rendered && rendered.ok);
        // The import phase can leave the original tab on an article page, so the
        // rest of the run gets a fresh reader tab that reads from IndexedDB.
        await env.resetReader();
        return {
            ok,
            detail: `${result.sources} feeds, ${result.items} articles, feed click: ${selected && selected.clicked}, list rows ${rendered && rendered.rows}, status ` +
                (result.statuses || []).map((row) => row[1]).join("/")
        };
    });

    add("article opens, iframe present", async () => {
        const context = await reader();
        // The list is empty until a feed is picked in the left pane.
        await bidi.evalIn(
            context,
            `(async () => {
                if (document.querySelectorAll(".articles-list-item").length) { return JSON.stringify({ skipped: true }); }
                const list = document.querySelector("#feed-list").view;
                const row = document.querySelector("#feeds .source");
                if (list && list.select && row && row.view) {
                    list.select(row.view, {}, true);
                }
                return JSON.stringify({ skipped: false });
            })()`
        );
        await waitFor(
            bidi,
            context,
            `JSON.stringify({ ok: document.querySelectorAll(".articles-list-item").length > 0 })`,
            15000
        );
        const result = await bidi.evalIn(
            context,
            `(async () => {
                const rows = document.querySelectorAll(".articles-list-item");
                const list = window.app && window.app.articles && window.app.articles.articleList;
                // Not every item carries text: pick the first one that does, so the
                // check measures rendering instead of whatever the feed sent today.
                const withText = Array.from(rows).find((el) => {
                    const model = el.view && el.view.model;
                    return model && String(model.get("content") || "").length > 200;
                });
                const row = withText || rows[0];
                if (!rows.length || !row.view || !list || !list.select) {
                    return JSON.stringify({
                        rows: rows.length,
                        noSelect: true,
                        hasView: !!list,
                        hasSelect: !!(list && list.select),
                        hasRowView: !!(row && row.view)
                    });
                }
                list.select(row.view, {}, true);
                await new Promise((resolve) => setTimeout(resolve, 3500));
                const frame = document.querySelector('[name="sandbox"]');
                const doc = frame && frame.contentDocument;
                const root = doc && doc.querySelector("#smart-rss-content");
                const images = root ? Array.from(root.querySelectorAll("img")) : [];
                return JSON.stringify({
                    rows: rows.length,
                    sandbox: !!frame,
                    chars: root ? root.textContent.length : 0,
                    images: images.length,
                    brokenImages: images.filter((i) => i.complete && i.naturalWidth === 0).length,
                    scripts: doc ? doc.querySelectorAll("script").length : -1,
                    injectedScript: root ? root.querySelectorAll("script").length : -1,
                    stillReader: location.href.indexOf("/rss.html") !== -1,
                    loadingClass: document.body.classList.contains("loading")
                });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        if (result.noSelect) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        const ok =
            result.rows > 0 &&
            result.sandbox &&
            result.chars > 0 &&
            result.scripts === 0 &&
            result.injectedScript === 0 &&
            result.brokenImages === 0 &&
            result.loadingClass === false &&
            result.stillReader;
        return {
            ok,
            detail: `rows ${result.rows}, text ${result.chars}, images ${result.images} (broken ${result.brokenImages}), scripts in content ${result.injectedScript}, loading class ${result.loadingClass}`
        };
    });

    add("date groups: keys are unique", async () => {
        const context = await reader();
        const result = await bidi.evalIn(
            context,
            `(async () => {
                const Group = await new Promise((resolve) => requirejs(["models/Group"], resolve));
                const now = new Date();
                const day = 86400000;
                const year = now.getFullYear();
                const dates = [
                    now,
                    new Date(now.getTime() - day),
                    new Date(now.getTime() - 3 * day),
                    new Date(now.getTime() - 10 * day),
                    new Date(now.getTime() - 21 * day),
                    new Date(now.getFullYear(), 1, 10),
                    new Date(now.getFullYear(), 0, 1),
                    new Date(now.getFullYear() - 1, 11, 31),
                    new Date(now.getFullYear() - 1, 2, 10),
                    new Date(now.getFullYear() - 2, 2, 10),
                    new Date(year, now.getMonth() + 1, 1),
                    new Date(year, now.getMonth() + 1, 15)
                ];
                const samples = dates.map((date) => Group.getGroup(date));
                const produced = samples.map((entry) => entry.groupKey);
                // Different dates may legitimately share one group, so check the
                // other direction: one key must not mean two different headers,
                // and the key must carry the branch namespace.
                const byKey = {};
                samples.forEach((entry) => {
                    const key = String(entry.groupKey);
                    byKey[key] = byKey[key] || [];
                    if (byKey[key].indexOf(String(entry.title)) === -1) { byKey[key].push(String(entry.title)); }
                });
                const conflicted = Object.keys(byKey).filter((key) => byKey[key].length > 1);
                const namespaced = produced.every((key) => /^[dwmy]/.test(String(key)));
                const monthsOk = produced.filter((key) => String(key).indexOf("m") === 0).every((key) => /^m\\d{4}-\\d{1,2}$/.test(String(key)));
                const weeksOk = produced.filter((key) => String(key).indexOf("w") === 0).every((key) => /^w\\d{4}-\\d+$/.test(String(key)));
                const marchA = Group.getGroup(new Date(2025, 2, 10)).groupKey;
                const marchB = Group.getGroup(new Date(2026, 2, 10)).groupKey;
                return JSON.stringify({
                    produced,
                    titles: samples.map((entry) => String(entry.title).slice(0, 12)),
                    conflicted,
                    namespaced,
                    monthsOk,
                    weeksOk,
                    marchDistinct: marchA !== marchB,
                    marchKeys: [marchA, marchB]
                });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        const ok =
            result.namespaced &&
            result.monthsOk &&
            result.weeksOk &&
            result.marchDistinct &&
            (result.conflicted || []).length === 0;
        return {
            ok,
            detail: `keys: ${(result.produced || []).join(", ")}; conflicts ${(result.conflicted || []).length}; March 2025/2026: ${(result.marchKeys || []).join(" vs ")}`
        };
    });

    add("sanitizer: dangerous constructs are stripped", async () => {
        // The payload test below calls the sanitiser directly, so a view that
        // stopped calling it would still pass. Assert the wiring too.
        const contentViewSource = fs.readFileSync(path.join(ROOT, "src/scripts/app/views/contentView.js"), "utf8");
        const wiredIntoView = /safeHtml\.sanitizeHtml\s*\(/.test(contentViewSource);
        const context = await reader();
        const result = await bidi.evalIn(
            context,
            `(async () => {
                const safeHtml = await new Promise((resolve) => requirejs(["helpers/safeHtml"], resolve));
                const payloads = [
                    "<p>ok</p><script>window.__s1=1</script>",
                    '<img src="x" onerror="window.__s2=1">',
                    '<a href="javascript:window.__s3=1">x</a>',
                    "<iframe src='https://example.com'></iframe>",
                    "<form action='https://example.com'><input name='q'></form>",
                    "<div style='background:url(javascript:alert(1))'>x</div>"
                ];
                const out = payloads.map((html) => safeHtml.sanitizeHtml(html));
                return JSON.stringify({
                    scripts: out.filter((html) => /<script/i.test(html)).length,
                    handlers: out.filter((html) => /\\son[a-z]+=/i.test(html)).length,
                    jsUrls: out.filter((html) => /javascript:/i.test(html)).length,
                    frames: out.filter((html) => /<(iframe|form)/i.test(html)).length,
                    keptText: out[0].indexOf("ok") !== -1
                });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        const ok =
            result.scripts === 0 &&
            result.handlers === 0 &&
            result.jsUrls === 0 &&
            result.frames === 0 &&
            result.keptText &&
            wiredIntoView;
        return {
            ok,
            detail: `scripts ${result.scripts}, on* attributes ${result.handlers}, javascript: ${result.jsUrls}, iframe/form ${result.frames}, text kept: ${result.keptText}, call in contentView: ${wiredIntoView}`
        };
    });

    add("export: .smart without passwords, OPML without double escaping", async () => {
        const context = await reader();
        const counts = await bidi.evalIn(
            context,
            `JSON.stringify({ sources: bg.sources.length, items: bg.items.length })`
        );
        await bidi.evalIn(context, `JSON.stringify({ opened: (browser.runtime.openOptionsPage(), true) })`);
        let options = null;
        for (let i = 0; i < 24; i++) {
            options = await bidi.findContext((c) => c.url.indexOf("/options.html") !== -1);
            if (options) {
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        if (!options) {
            return { ok: false, detail: "settings page did not open" };
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
        // The controls only exist after options.js has run, so their count is a
        // cheap proof that the page booted instead of showing an error line.
        const rendered = await bidi.evalIn(
            options,
            `JSON.stringify({
                controls: document.querySelectorAll("input, select, textarea, button").length,
                bodyText: (document.body.textContent || "").slice(0, 80)
            })`
        );
        if (!rendered || rendered.controls < 10) {
            return { ok: false, detail: "settings page did not render: " + JSON.stringify(rendered) };
        }
        await bidi.evalIn(options, INSTALL_CSP_COLLECTOR);
        await bidi.evalIn(
            options,
            `(() => { window.__errors = []; window.addEventListener("error", (event) => window.__errors.push(String(event.message).slice(0, 160))); return JSON.stringify({ ok: true }); })()`
        );
        const buildProbe = await bidi.evalIn(
            options,
            `(() => {
                try {
                    const folders = bg.folders.toJSON();
                    const sources = bg.sources.toJSON().map((source) => {
                        const copy = Object.assign({}, source);
                        delete copy.username;
                        delete copy.password;
                        return copy;
                    });
                    const items = bg.items.toJSON();
                    return JSON.stringify({ folders: folders.length, sources: sources.length, items: items.length, bytes: JSON.stringify({ folders, sources, items }).length });
                } catch (error) {
                    return JSON.stringify({ error: String((error && error.message) || error) });
                }
            })()`
        );
        const result = await bidi.evalIn(
            options,
            `(async () => {
                const grab = async (buttonId, linkId) => {
                    const button = document.querySelector("#" + buttonId);
                    const link = document.querySelector("#" + linkId);
                    if (!button || !link) { return { error: "missing #" + buttonId }; }
                    let thrown = null;
                    let href = "";
                    let hrefImmediately = "";
                    // The page may still be wiring its handlers when the first
                    // click lands, so a real user would just click again.
                    for (let attempt = 0; attempt < 5; attempt++) {
                        try { button.click(); } catch (e) { thrown = e.message; }
                        if (attempt === 0) { hrefImmediately = link.getAttribute("href") || ""; }
                        for (let i = 0; i < 5; i++) {
                            await new Promise((resolve) => setTimeout(resolve, 200));
                            href = link.getAttribute("href") || "";
                            if (href.indexOf("blob:") === 0) { break; }
                        }
                        if (href.indexOf("blob:") === 0) { break; }
                    }
                    if (href.indexOf("blob:") !== 0) {
                        return {
                            error: "no blob link",
                            href,
                            hrefImmediately,
                            text: link.textContent,
                            linkStillInDom: document.contains(link),
                            pageUrl: location.href.slice(-20),
                            ready: document.readyState,
                            thrown,
                            disabled: button.disabled,
                            hidden: button.hidden,
                            bgItems: typeof bg !== "undefined" && bg.items ? bg.items.length : null
                        };
                    }
                    try {
                        return { text: await (await fetch(href)).text() };
                    } catch (e) {
                        return { error: "fetch " + e.message };
                    }
                };
                const smart = await grab("export-smart", "smart-exported");
                const opml = await grab("export-opml", "opml-exported");
                const settings = await grab("export-settings", "settings-exported");
                let smartInfo = smart.error ? smart : { error: null };
                if (smart.text) {
                    try {
                        const data = JSON.parse(smart.text);
                        const sources = data.sources || [];
                        smartInfo = {
                            sources: sources.length,
                            items: (data.items || []).length,
                            leaks: sources.filter((s) => "username" in s || "password" in s || /\\/\\/[^/]*@/.test(s.url || "")).length,
                            specialTitle: sources.some((s) => (s.title || "").indexOf("&") !== -1),
                            credsSource: sources.some((s) => /user:secret/.test(s.url || ""))
                        };
                    } catch (e) {
                        smartInfo = { error: "JSON " + e.message };
                    }
                }
                let settingsOk = false;
                if (settings.text) {
                    try {
                        settingsOk = Object.keys(JSON.parse(settings.text).settings || {}).length > 0;
                    } catch (e) {
                        settingsOk = false;
                    }
                }
                const opmlInfo = opml.text
                    ? {
                          bytes: opml.text.length,
                          doubleEscaped: (opml.text.match(/&amp;amp;/g) || []).length,
                          escapedAmp: (opml.text.match(/&amp;(?!amp;)/g) || []).length,
                          rawAmp: (opml.text.match(/&(?!amp;|lt;|gt;|quot;|apos;)/g) || []).length,
                          rawLt: (opml.text.match(/<(?![/?!]|outline|head|body|title|dateCreated|dateModified|ownerName|opml)/g) || []).length,
                          wellFormed: opml.text.indexOf("<opml") !== -1 && opml.text.indexOf("</opml>") !== -1
                      }
                    : { error: opml.error };
                return JSON.stringify({ smartInfo, opmlInfo, settingsOk, errors: window.__errors || [] });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        const smartOk =
            result.smartInfo &&
            !result.smartInfo.error &&
            result.smartInfo.sources > 0 &&
            result.smartInfo.leaks === 0 &&
            result.smartInfo.credsSource === false &&
            result.smartInfo.specialTitle === true;
        const opmlOk =
            result.opmlInfo &&
            !result.opmlInfo.error &&
            result.opmlInfo.doubleEscaped === 0 &&
            result.opmlInfo.escapedAmp > 0 &&
            result.opmlInfo.rawAmp === 0 &&
            result.opmlInfo.wellFormed;
        return {
            ok: smartOk && opmlOk && result.settingsOk === true,
            detail: `data build: ${JSON.stringify(buildProbe)}; .smart ${JSON.stringify(result.smartInfo)}; settings ${result.settingsOk}; OPML ${JSON.stringify(result.opmlInfo)}; errors: ${JSON.stringify(result.errors || [])}`
        };
    });

    add("settings: side menu, panels and switches instead of Yes/No", async () => {
        const options = await bidi.findContext((c) => c.url.indexOf("/options.html") !== -1);
        if (!options) {
            return { ok: false, detail: "settings page is not open" };
        }
        const state = await bidi.evalIn(
            options,
            `(async () => {
                const items = Array.from(document.querySelectorAll(".side-item"));
                const panels = Array.from(document.querySelectorAll(".panel"));
                const visible = panels.filter((panel) => !panel.hidden).map((panel) => panel.dataset.panel);
                const switches = document.querySelectorAll("#panels input.switch").length;
                const openBooleanSelects = Array.from(
                    document.querySelectorAll("#panels select:not(.switch-source)")
                ).filter((select) => {
                    const values = Array.from(select.options).map((option) => option.value);
                    return values.length === 2 && values.includes("true") && values.includes("false");
                }).length;

                const target = items.find((item) => item.dataset.go === "feeds");
                if (target) { target.click(); }
                await new Promise((resolve) => setTimeout(resolve, 250));
                const afterNav = panels.filter((panel) => !panel.hidden).map((panel) => panel.dataset.panel);
                const navMarked = Array.from(document.querySelectorAll(".side-item.current")).map((item) => item.dataset.go);

                let toggle = null;
                const select = document.querySelector("#selectFirstArticle");
                const box = select ? select.parentNode.querySelector("input.switch") : null;
                if (box) {
                    const before = bg.settings.get("selectFirstArticle");
                    box.checked = !box.checked;
                    box.dispatchEvent(new Event("change", { bubbles: true }));
                    await new Promise((resolve) => setTimeout(resolve, 350));
                    const after = bg.settings.get("selectFirstArticle");
                    box.checked = !box.checked;
                    box.dispatchEvent(new Event("change", { bubbles: true }));
                    await new Promise((resolve) => setTimeout(resolve, 350));
                    toggle = { before, after, restored: bg.settings.get("selectFirstArticle") };
                }
                return JSON.stringify({
                    items: items.length,
                    panels: panels.length,
                    visible,
                    switches,
                    openBooleanSelects,
                    afterNav,
                    navMarked,
                    toggle
                });
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok =
            state.items === 8 &&
            state.panels === 8 &&
            (state.visible || []).length === 1 &&
            state.switches >= 18 &&
            state.openBooleanSelects === 0 &&
            (state.afterNav || []).length === 1 &&
            state.afterNav[0] === "feeds" &&
            (state.navMarked || [])[0] === "feeds" &&
            !!state.toggle &&
            state.toggle.before !== state.toggle.after &&
            state.toggle.restored === state.toggle.before;
        return {
            ok,
            detail: `sections ${state.items}, panels ${state.panels}, visible ${(state.visible || []).join(",")}; switches ${state.switches}, open Yes/No ${state.openBooleanSelects}; after click ${(state.afterNav || []).join(",")} (${(state.navMarked || []).join(",")}); switch ${JSON.stringify(state.toggle)}`
        };
    });

    add("theme manager: radio for light and dark, choice persists", async () => {
        const options = await bidi.findContext((c) => c.url.indexOf("/options.html") !== -1);
        if (!options) {
            return { ok: false, detail: "settings page is not open" };
        }
        const state = await bidi.evalIn(
            options,
            `(async () => {
                const previous = {
                    theme: bg.settings.get("theme"),
                    themeLight: bg.settings.get("themeLight"),
                    themeDark: bg.settings.get("themeDark")
                };
                const groups = Array.from(document.querySelectorAll("#theme-list .theme-group"));
                const radios = Array.from(document.querySelectorAll("#theme-list input[type=radio]"));
                const target = document.querySelector('#theme-list .theme-option[data-theme-id="midnight"] input');
                if (target) {
                    target.checked = true;
                    target.dispatchEvent(new Event("change", { bubbles: true }));
                }
                await new Promise((resolve) => setTimeout(resolve, 400));
                const after = {
                    theme: bg.settings.get("theme"),
                    themeDark: bg.settings.get("themeDark"),
                    themeLight: bg.settings.get("themeLight")
                };
                const inUse = Array.from(document.querySelectorAll("#theme-list .theme-option"))
                    .filter((row) => (row.querySelector(".theme-state").textContent || "").length > 0)
                    .map((row) => row.dataset.themeId);
                const checkedCount = Array.from(document.querySelectorAll("#theme-list input[type=radio]:checked")).length;
                bg.settings.save("theme", previous.theme);
                bg.settings.save("themeLight", previous.themeLight);
                bg.settings.save("themeDark", previous.themeDark);
                return JSON.stringify({
                    groups: groups.map((g) => g.dataset.mode),
                    radios: radios.length,
                    after,
                    inUse,
                    checkedCount
                });
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok =
            (state.groups || []).join(",") === "light,dark" &&
            state.radios === 6 &&
            state.after.theme === "midnight" &&
            state.after.themeDark === "midnight" &&
            (state.inUse || []).length === 1 &&
            state.inUse[0] === "midnight";
        return {
            ok,
            detail: `groups ${(state.groups || []).join("/")}, radios ${state.radios}; selected ${state.after.theme} (dark->${state.after.themeDark}); "in use" ${(state.inUse || []).join(",")}`
        };
    });

    add("CSP: no violations and remote images load", async () => {
        const context = await reader();
        const main = await bidi.evalIn(context, `JSON.stringify(window.__csp || [])`);
        const options = await bidi.findContext((c) => c.url.indexOf("/options.html") !== -1);
        const optionsViolations = options ? await bidi.evalIn(options, `JSON.stringify(window.__csp || [])`) : [];
        // The article iframe is a sandboxed document without scripts, so no
        // listener can live there: a blocked resource shows up as a failed load.
        // This probe is the same policy (same extension page CSP) and it is
        // observable: img-src must allow a remote image.
        const imageProbe = await bidi.evalIn(
            context,
            `(async () => {
                const image = new Image();
                const loaded = new Promise((resolve) => {
                    image.onload = () => resolve(true);
                    image.onerror = () => resolve(false);
                    setTimeout(() => resolve("timeout"), 8000);
                });
                image.src = "https://upload.wikimedia.org/wikipedia/commons/6/6a/JavaScript-logo.png?smoke=" + Date.now();
                const result = await loaded;
                return JSON.stringify({ loaded: result, width: image.naturalWidth });
            })()`
        );
        const violations = [].concat(main || [], optionsViolations || []);
        const ok = violations.length === 0 && imageProbe && imageProbe.loaded === true;
        return {
            ok,
            detail:
                (violations.length === 0 ? "no violations in reader or settings" : JSON.stringify(violations.slice(0, 5))) +
                `; remote image: ${JSON.stringify(imageProbe)} (the article iframe has no listener - a block shows up as a broken image, caught by the article check)`
        };
    });

    add("localization: Russian table is complete", async () => {
        const locales = readLocales();
        const en = locales.find((locale) => locale.name === "en");
        const ru = locales.find((locale) => locale.name === "ru");
        if (!en || !ru) {
            return { ok: false, detail: "no en.js or ru.js" };
        }
        const missing = Object.keys(en.strings).filter((key) => !(key in ru.strings));
        const extra = Object.keys(ru.strings).filter((key) => !(key in en.strings));
        const others = locales
            .filter((locale) => locale.name !== "en" && locale.name !== "ru")
            .map((locale) => `${locale.name}:${Object.keys(locale.strings).length}`);
        return {
            ok: missing.length === 0 && extra.length === 0,
            detail:
                `en ${Object.keys(en.strings).length} / ru ${Object.keys(ru.strings).length}` +
                (missing.length ? `, missing: ${missing.join(",")}` : "") +
                (extra.length ? `, extra: ${extra.join(",")}` : "") +
                `; other locales (partial): ${others.join(" ")}`
        };
    });

    add("auto-cleanup: 60 days to trash, 30 out of trash, no instant delete", async () => {
        // Runtime deletion is not exercised here: it needs FeedLoader inside the
        // reader page, and every page timer in a background tab is throttled.
        // Instead: the real settings, the migration marker, and the shape of the
        // code that does the deleting.
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `JSON.stringify({
                autoremoveDays: bg.settings.get("autoremove"),
                trashDays: bg.settings.get("autoremovetrash"),
                mode: bg.settings.get("autoremovesetting"),
                version: bg.settings.get("version")
            })`
        );
        const loaderSource = fs.readFileSync(path.join(ROOT, "src/scripts/bgprocess/models/FeedLoader.js"), "utf8");
        const start = loaderSource.indexOf("removeOldItems()");
        const body = start === -1 ? "" : loaderSource.slice(start, loaderSource.indexOf("\n        }", start));
        const trashes = /item\.trash\(\)/.test(body);
        const noHardDelete = !/markAsDeleted/.test(body);
        const skipsTrashed = /trashed:\s*false/.test(body);
        const bgSource = fs.readFileSync(path.join(ROOT, "src/scripts/bgprocess/bg.js"), "utf8");
        const migration = /version\s*<\s*2/.test(bgSource) && /settings\.save\("version", 2\)/.test(bgSource);
        // The trash is swept on its own slow alarm now; feeds still tick every
        // minute. A minute-by-minute sweep was 1440 wake-ups a day for a
        // timer measured in weeks.
        const alarms = await bidi.evalIn(
            context,
            `(async () => {
                const all = await browser.alarms.getAll();
                return JSON.stringify(all.map((a) => ({ name: a.name, period: a.periodInMinutes })));
            })()`
        );
        const list = Array.isArray(alarms) ? alarms : [];
        const scheduler = list.find((a) => a.name === "scheduler");
        const cleanup = list.find((a) => a.name === "trash-cleanup");
        const alarmsOk = !!scheduler && scheduler.period === 1 && !!cleanup && cleanup.period === 720;
        const sweepsOnce = /cleanTrash\(\);/.test(bgSource) && !/alarm\.name === "scheduler"[^}]*markAsDeleted/s.test(bgSource);
        const ok =
            Number(state.autoremoveDays) === 60 &&
            Number(state.trashDays) === 30 &&
            Number(state.version) >= 2 &&
            state.mode === "KEEP_UNREAD" &&
            trashes &&
            noHardDelete &&
            skipsTrashed &&
            migration &&
            alarmsOk &&
            sweepsOnce;
        return {
            ok,
            detail: `settings ${state.autoremoveDays}/${state.trashDays} days (${state.mode}), version ${state.version}; removeOldItems -> trash(): ${trashes}, no markAsDeleted: ${noHardDelete}, skips already deleted: ${skipsTrashed}, v2 migration: ${migration}; alarms ${JSON.stringify(list)}, one pass at startup: ${sweepsOnce}`
        };
    });

    add("accessibility: language, list roles and selection state", async () => {
        const context = await reader();
        // Do not inherit the selection the previous check left behind.
        await bidi.evalIn(
            context,
            `(async () => {
                if (document.querySelectorAll(".articles-list-item").length) { return JSON.stringify({ skipped: true }); }
                const list = document.querySelector("#feed-list").view;
                const row = document.querySelector("#feeds .source");
                if (list && list.select && row && row.view) { list.select(row.view, {}, true); }
                return JSON.stringify({ skipped: false });
            })()`
        );
        await waitFor(bidi, context, `JSON.stringify({ ok: document.querySelectorAll(".articles-list-item").length > 0 })`, 15000);
        // The list renders in idle blocks of 100 rows, and a rebuild restores
        // the previous selection only once every block is in. Wait for the
        // selection to settle instead of sampling the first block.
        await waitFor(
            bidi,
            context,
            `JSON.stringify({ ok: document.querySelectorAll('.articles-list-item[aria-selected="true"]').length === 1 })`,
            15000
        );
        const state = await bidi.evalIn(
            context,
            `JSON.stringify({
                lang: document.documentElement.lang,
                settingLang: bg.settings.get("lang"),
                feedRole: (document.getElementById("feed-list") || {}).getAttribute ? document.getElementById("feed-list").getAttribute("role") : null,
                articleRole: (document.getElementById("article-list") || {}).getAttribute ? document.getElementById("article-list").getAttribute("role") : null,
                multiselect: document.getElementById("article-list") ? document.getElementById("article-list").getAttribute("aria-multiselectable") : null,
                rows: document.querySelectorAll(".articles-list-item").length,
                optionRows: document.querySelectorAll('.articles-list-item[role="option"]').length,
                selected: document.querySelectorAll('.articles-list-item[aria-selected="true"]').length,
                pinRole: (document.querySelector(".item-pin") || {}).getAttribute ? document.querySelector(".item-pin").getAttribute("role") : null,
                pinTab: document.querySelector(".item-pin") ? document.querySelector(".item-pin").getAttribute("tabindex") : null,
                pinPressed: document.querySelector(".item-pin") ? document.querySelector(".item-pin").getAttribute("aria-pressed") : null,
                liveCounters: document.querySelectorAll('.source-counter[aria-live="polite"]').length
            })`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok =
            state.lang === state.settingLang &&
            state.feedRole === "listbox" &&
            state.articleRole === "listbox" &&
            state.multiselect === "true" &&
            state.rows > 0 &&
            state.optionRows === state.rows &&
            state.selected === 1 &&
            state.pinRole === "button" &&
            state.pinTab === "0" &&
            state.pinPressed !== null &&
            state.liveCounters > 0;
        return {
            ok,
            detail: `lang ${state.lang} (setting ${state.settingLang}); lists ${state.feedRole}/${state.articleRole}, multiselect ${state.multiselect}; option ${state.optionRows}/${state.rows}, selected ${state.selected}; pin ${state.pinRole}/${state.pinTab}/pressed ${state.pinPressed}; aria-live counters ${state.liveCounters}`
        };
    });

    add("article id: cross-feed collision is detected instead of overwriting the article", async () => {
        const context = await reader();
        const result = await bidi.evalIn(
            context,
            `(async () => {
                const IdCollision = await new Promise((resolve) => requirejs(["../bgprocess/modules/IdCollision"], resolve));
                const existing = {
                    get: (name) => ({ id: "abc12345", sourceID: "45", title: "First article" })[name]
                };
                const otherFeed = IdCollision.isIdCollision(existing, "345");
                const sameFeed = IdCollision.isIdCollision(existing, "45");
                const nothing = IdCollision.isIdCollision(null, "45");
                // report is the production path: it logs once per pair.
                const errors = [];
                const original = console.error;
                console.error = function () { errors.push(String(arguments[0])); };
                IdCollision.report(existing, { title: "Second article" }, "345");
                IdCollision.report(existing, { title: "Second article" }, "345");
                console.error = original;
                return JSON.stringify({ otherFeed, sameFeed, nothing, reported: errors.length, message: errors[0] || "" });
            })()`
        );
        if (!result || result.__exception) {
            return { ok: false, detail: JSON.stringify(result) };
        }
        // The loop itself cannot run here (FeedLoader is a background module),
        // so at least require that the parser loop calls the detector.
        const loaderSource = fs.readFileSync(path.join(ROOT, "src/scripts/bgprocess/models/FeedLoader.js"), "utf8");
        const wired = /IdCollision\.isIdCollision\(existingItem, modelId\)/.test(loaderSource) &&
            /IdCollision\.report\(existingItem, item, modelId\)/.test(loaderSource);
        const ok =
            result.otherFeed === true &&
            result.sameFeed === false &&
            result.nothing === false &&
            result.reported === 1 &&
            /id collision/.test(result.message) &&
            wired;
        return {
            ok,
            detail: `other feed: ${result.otherFeed}, same feed: ${result.sameFeed}, empty: ${result.nothing}; log messages: ${result.reported}; called from the parser loop: ${wired}; text: ${String(result.message).slice(0, 80)}`
        };
    });

    add("themes: all six palettes, switching and contrast of the selected row", async () => {
        const context = await reader();
        const before = await bidi.evalIn(
            context,
            `JSON.stringify({
                setting: bg.settings.get("theme"),
                applied: document.documentElement.dataset.theme,
                bg: getComputedStyle(document.body).backgroundColor,
                text: getComputedStyle(document.body).color
            })`
        );
        // Walk every palette and read the real computed colours back, plus the
        // colours of a selected row (the text the user actually looks at).
        const probe = `JSON.stringify({
            applied: document.documentElement.dataset.theme,
            bg: getComputedStyle(document.body).backgroundColor,
            text: getComputedStyle(document.body).color,
            white: getComputedStyle(document.documentElement).getPropertyValue("--white").trim(),
            appBg: getComputedStyle(document.documentElement).getPropertyValue("--app-bg").trim(),
            paneBg: getComputedStyle(document.documentElement).getPropertyValue("--pane-bg").trim(),
            selBg: getComputedStyle(document.documentElement).getPropertyValue("--selection-bg").trim(),
            selFg: getComputedStyle(document.documentElement).getPropertyValue("--selection-fg").trim(),
            unvisited: getComputedStyle(document.documentElement).getPropertyValue("--blue-70").trim(),
            frameTheme: (() => {
                const frame = document.querySelector('[name="sandbox"]');
                return frame && frame.contentDocument ? frame.contentDocument.documentElement.dataset.theme : null;
            })(),
            frameWhite: (() => {
                const frame = document.querySelector('[name="sandbox"]');
                return frame && frame.contentDocument
                    ? getComputedStyle(frame.contentDocument.documentElement).getPropertyValue("--white").trim()
                    : null;
            })()
        })`;
        const seen = [];
        for (const id of ["frost", "paper", "sage", "coal", "midnight", "dusk"]) {
            await bidi.evalIn(context, `JSON.stringify({ saved: (bg.settings.save("theme", ${JSON.stringify(id)}), true) })`);
            let state = null;
            for (let i = 0; i < 16; i++) {
                await new Promise((resolve) => setTimeout(resolve, 250));
                state = await bidi.evalIn(context, probe);
                if (state && state.applied === id) {
                    break;
                }
            }
            seen.push({ id, state });
        }
        // Put the previous theme back so the rest of the run sees the default.
        await bidi.evalIn(context, `JSON.stringify({ restored: (bg.settings.save("theme", ${JSON.stringify(before && before.setting || "frost")}), true) })`);

        const contrast = (a, b) => {
            const parse = (value) => {
                const m = /^#([0-9a-f]{6})$/i.exec(value || "");
                return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16) / 255) : null;
            };
            const lum = (rgb) => {
                const f = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
                return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
            };
            const x = parse(a);
            const y = parse(b);
            if (!x || !y) {
                return null;
            }
            const hi = Math.max(lum(x), lum(y));
            const lo = Math.min(lum(x), lum(y));
            return (hi + 0.05) / (lo + 0.05);
        };

        const problems = [];
        seen.forEach(({ id, state }) => {
            if (!state || state.applied !== id) {
                problems.push(`${id}: not applied`);
                return;
            }
            if (state.white !== state.selBg && !state.white) {
                problems.push(`${id}: empty palette`);
            }
            const selection = contrast(state.selFg, state.selBg);
            if (selection === null || selection < 4.5) {
                problems.push(`${id}: selection text ${selection === null ? "?" : selection.toFixed(2)}:1`);
            }
            const unvisited = contrast(state.unvisited, state.white);
            if (unvisited === null || unvisited < 4.5) {
                problems.push(`${id}: unread author ${unvisited === null ? "?" : unvisited.toFixed(2)}:1`);
            }
            if (state.frameTheme !== id || state.frameWhite !== state.white) {
                problems.push(`${id}: iframe ${state.frameTheme}/${state.frameWhite}`);
            }
            if (state.paneBg && state.paneBg !== state.white) {
                problems.push(`${id}: pane ${state.paneBg} != --white ${state.white}`);
            }
        });

        // The body background must be exactly the palette's own --app-bg: that is
        // what "the palette really reached the document" means.
        const toRgb = (hex) => {
            const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
            if (!m) {
                return null;
            }
            return [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)).join(", ");
        };
        let matchedBackground = 0;
        seen.forEach(({ id, state }) => {
            if (!state) {
                return;
            }
            const expected = toRgb(state.appBg || state.white);
            if (expected && state.bg === `rgb(${expected})`) {
                matchedBackground++;
            } else {
                problems.push(`${id}: background ${state.bg} instead of rgb(${expected})`);
            }
        });

        const ok = problems.length === 0 && seen.length === 6 && matchedBackground === 6;
        return {
            ok,
            detail: `before: ${before && before.applied} ${before && before.bg}; palettes ${seen.length}, background matched --app-bg in ${matchedBackground}; selection and unread author >=4.5:1 in all; iframe inherits the palette${problems.length ? "; problems: " + problems.join("; ") : ""}`
        };
    });

    add("markers: SVG mask in theme colour, three states", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `(async () => {
                bg.settings.save("theme", "coal");
                let rows = [];
                for (let i = 0; i < 20 && !rows.length; i++) {
                    await new Promise((r) => setTimeout(r, 200));
                    rows = Array.from(document.querySelectorAll(".articles-list-item")).slice(0, 3);
                }
                if (rows.length < 2) {
                    return JSON.stringify({ rows: rows.length });
                }
                rows.forEach((row) => row.classList.remove("pinned"));
                rows[0].classList.remove("unread", "unvisited");
                rows[1].classList.add("unread");
                rows[1].classList.remove("unvisited");
                if (rows[2]) { rows[2].classList.add("pinned"); }
                await new Promise((r) => setTimeout(r, 150));
                const read = (row) => {
                    const pin = row.querySelector(".item-pin");
                    if (!pin) { return null; }
                    const cs = getComputedStyle(pin, "::before");
                    const mask = cs.maskImage || cs.webkitMaskImage || "";
                    return {
                        color: cs.backgroundColor,
                        svg: mask.indexOf("data:image/svg+xml") !== -1,
                        size: cs.width
                    };
                };
                const result = {
                    accent: getComputedStyle(document.documentElement).getPropertyValue("--blue-50").trim(),
                    read: read(rows[0]),
                    unread: read(rows[1]),
                    pinned: rows[2] ? read(rows[2]) : null
                };
                if (rows[2]) { rows[2].classList.remove("pinned"); }
                return JSON.stringify(result);
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const hexToRgb = (hex) => {
            const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
            return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)).join(", ") : null;
        };
        const accent = hexToRgb(state.accent);
        const ok =
            state.read && state.read.svg &&
            state.unread && state.unread.svg && state.unread.color === `rgb(${accent})` &&
            state.pinned && state.pinned.svg && state.pinned.color === `rgb(${accent})` &&
            state.read.color !== state.unread.color;
        return {
            ok,
            detail: `accent ${state.accent}; read ${state.read && state.read.color}, unread ${state.unread && state.unread.color}, pinned ${state.pinned && state.pinned.color}; SVG mask on all three: ${!!(state.read && state.read.svg && state.unread && state.unread.svg && state.pinned && state.pinned.svg)}`
        };
    });

    add("toolbar: all icons are vector masks in theme colour", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `JSON.stringify((() => {
                const buttons = Array.from(document.querySelectorAll(".toolbar .button"));
                const withIcon = buttons.filter((b) => b.classList.contains("vector") || b.style.background);
                const vectors = withIcon.filter((b) => b.classList.contains("vector"));
                const first = vectors[0];
                const cs = first ? getComputedStyle(first, "::before") : null;
                return {
                    buttons: buttons.length,
                    withIcon: withIcon.length,
                    vectors: vectors.length,
                    pngs: withIcon.filter((b) => !b.classList.contains("vector")).map((b) => b.dataset.action),
                    color: cs ? cs.backgroundColor : null,
                    mask: cs ? (cs.maskImage || "").slice(0, 30) : null,
                    size: cs ? cs.width : null,
                    accent: getComputedStyle(document.documentElement).getPropertyValue("--blue-50").trim()
                };
            })())`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok =
            state.withIcon >= 10 &&
            state.vectors === state.withIcon &&
            state.pngs.length === 0 &&
            state.mask && state.mask.indexOf("data:image/svg+xml") !== -1;
        return {
            ok,
            detail: `buttons ${state.buttons}, with icon ${state.withIcon}, vector ${state.vectors}${state.pngs.length ? ", PNG left: " + state.pngs.join(", ") : ""}; first ${state.size} colour ${state.color}; SVG mask: ${!!(state.mask && state.mask.indexOf("data:image/svg") !== -1)}`
        };
    });

    add("feed menu: every item has a vector icon in theme colour", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `(async () => {
                const row = document.querySelector("#feeds .source");
                if (!row) { return JSON.stringify({ noRow: true }); }
                const rect = row.getBoundingClientRect();
                row.dispatchEvent(new MouseEvent("mouseup", {
                    button: 2, bubbles: true, cancelable: true,
                    clientX: Math.round(rect.left + 40), clientY: Math.round(rect.top + 8)
                }));
                await new Promise((r) => setTimeout(r, 500));
                const menu = document.querySelector(".context-menu");
                if (!menu) { return JSON.stringify({ noMenu: true }); }
                const items = Array.from(menu.querySelectorAll(".context-menu-item")).map((item) => {
                    const icon = item.querySelector(".context-menu-icon");
                    const cs = icon ? getComputedStyle(icon) : null;
                    const mask = cs ? (cs.maskImage || cs.webkitMaskImage || "") : "";
                    return {
                        text: item.textContent.trim().slice(0, 24),
                        vector: icon ? icon.classList.contains("vector-icon") : false,
                        svg: mask.indexOf("data:image/svg+xml") !== -1,
                        color: cs ? cs.backgroundColor : null,
                        width: cs ? cs.width : null
                    };
                });
                const result = {
                    count: items.length,
                    items,
                    menuBg: getComputedStyle(menu).backgroundColor,
                    paneBg: getComputedStyle(document.documentElement).getPropertyValue("--pane-bg").trim()
                };
                // close the menu so it does not get in the way of the next checks
                menu.style.display = "none";
                return JSON.stringify(result);
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const empty = (state.items || []).filter((i) => !i.vector || !i.svg);
        const widths = new Set((state.items || []).map((i) => i.width));
        const ok = state.count >= 5 && empty.length === 0 && widths.size === 1;
        return {
            ok,
            detail: `items ${state.count}; without vector ${empty.map((i) => i.text).join(",") || "none"}; icon width ${[...widths].join("/")}; menu background ${state.menuBg}`
        };
    });

    add("feed properties: fields and buttons in theme colours", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `(async () => {
                bg.settings.save("theme", "coal");
                await new Promise((r) => setTimeout(r, 600));
                const view = document.querySelector("#feeds .source");
                if (!view || !view.view) { return JSON.stringify({ noRow: true }); }
                app.feeds.properties.show(view.view.model);
                await new Promise((r) => setTimeout(r, 500));
                const panel = document.querySelector("#properties");
                const read = (sel) => {
                    const el = panel.querySelector(sel);
                    if (!el) { return null; }
                    const cs = getComputedStyle(el);
                    return { bg: cs.backgroundColor, color: cs.color };
                };
                const result = {
                    shown: getComputedStyle(panel).display,
                    input: read("input[type=text]"),
                    select: read("select"),
                    ok: read("#prop-ok"),
                    cancel: read("#prop-cancel"),
                    accent: getComputedStyle(document.documentElement).getPropertyValue("--blue-50").trim(),
                    paneBg: getComputedStyle(document.documentElement).getPropertyValue("--pane-bg").trim()
                };
                app.feeds.properties.hide();
                return JSON.stringify(result);
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const hexToRgb = (hex) => {
            const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
            return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)).join(", ") : null;
        };
        const pane = hexToRgb(state.paneBg);
        const accent = hexToRgb(state.accent);
        const ok =
            state.shown !== "none" &&
            state.input && state.input.bg === `rgb(${pane})` &&
            state.select && state.select.bg === `rgb(${pane})` &&
            state.ok && state.ok.bg === `rgb(${accent})` &&
            state.cancel && state.cancel.bg !== `rgb(${accent})`;
        return {
            ok,
            detail: `input ${state.input && state.input.bg} (pane ${state.paneBg}), select ${state.select && state.select.bg}, OK ${state.ok && state.ok.bg}, Cancel ${state.cancel && state.cancel.bg}`
        };
    });

    add("article list: its own font size", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `(async () => {
                const before = bg.settings.get("listFontSize");
                bg.settings.save("listFontSize", "130");
                await new Promise((r) => setTimeout(r, 600));
                const list = document.querySelector("#article-list");
                const cs = getComputedStyle(list);
                const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
                const size = parseFloat(cs.fontSize);
                bg.settings.save("listFontSize", before || "100");
                await new Promise((r) => setTimeout(r, 300));
                const restored = parseFloat(getComputedStyle(list).fontSize);
                return JSON.stringify({
                    root: root,
                    size130: Math.round(size * 100) / 100,
                    restored: Math.round(restored * 100) / 100,
                    expected: Math.round(root * 1.3 * 100) / 100,
                    variable: cs.getPropertyValue("--list-font-size").trim()
                });
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok = Math.abs(state.size130 - state.expected) < 0.6 && Math.abs(state.restored - state.root) < 0.6;
        return {
            ok,
            detail: `root ${state.root}px; at 130% list ${state.size130}px (expected ${state.expected}); after restore ${state.restored}px`
        };
    });

    add("article: paragraphs without double spacing, empty ones hidden", async () => {
        const context = await reader();
        const state = await bidi.evalIn(
            context,
            `(async () => {
                const frame = document.querySelector('[name="sandbox"]');
                const doc = frame && frame.contentDocument;
                const root = doc && doc.querySelector("#smart-rss-content");
                if (!root) { return JSON.stringify({ noRoot: true }); }
                root.classList.remove("plain-text");
                root.innerHTML = '<p>First paragraph.</p>\\n\\n<p>Second paragraph.</p><p><br></p><p>Third paragraph.</p>';
                await new Promise((r) => setTimeout(r, 250));
                const visible = Array.from(root.querySelectorAll("p")).filter((p) => getComputedStyle(p).display !== "none");
                const box = (el) => el.getBoundingClientRect();
                const gap = visible.length > 1 ? Math.round(box(visible[1]).top - box(visible[0]).bottom) : null;
                const body = doc.defaultView.getComputedStyle(doc.body);
                const lineHeight = parseFloat(body.lineHeight);
                const fontSize = parseFloat(body.fontSize);
                return JSON.stringify({
                    whiteSpace: body.whiteSpace,
                    gap,
                    lineHeight,
                    fontSize,
                    marginBottom: doc.defaultView.getComputedStyle(visible[0]).marginBottom,
                    visibleParagraphs: visible.length,
                    hiddenEmpty: root.querySelectorAll("p").length - visible.length
                });
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        // The paragraph gap must be clearly smaller than a line, not "one and a half lines".
        const ok =
            state.whiteSpace === "normal" &&
            state.visibleParagraphs === 3 &&
            state.hiddenEmpty === 1 &&
            state.gap !== null && state.gap < state.lineHeight;
        return {
            ok,
            detail: `white-space ${state.whiteSpace}; visible paragraphs ${state.visibleParagraphs}, empty hidden ${state.hiddenEmpty}; gap ${state.gap}px with a line height of ${state.lineHeight}px (font ${state.fontSize}px, margin-bottom ${state.marginBottom})`
        };
    });

    add("article footer: link only, no duplicate URL", async () => {
        const context = await reader();
        // Same warm-up as the article check: without a feed the list is empty.
        await bidi.evalIn(
            context,
            `(async () => {
                if (document.querySelectorAll(".articles-list-item").length) { return JSON.stringify({ skipped: true }); }
                const list = document.querySelector("#feed-list").view;
                const row = document.querySelector("#feeds .source");
                if (list && list.select && row && row.view) {
                    list.select(row.view, {}, true);
                }
                return JSON.stringify({ skipped: false });
            })()`
        );
        await waitFor(
            bidi,
            context,
            `JSON.stringify({ ok: document.querySelectorAll(".articles-list-item").length > 0 })`,
            15000
        );
        const state = await bidi.evalIn(
            context,
            `(async () => {
                const rows = Array.from(document.querySelectorAll(".articles-list-item"));
                const list = window.app && window.app.articles && window.app.articles.articleList;
                const withText = rows.find((el) => {
                    const model = el.view && el.view.model;
                    return model && String(model.get("content") || "").length > 200;
                });
                const row = withText || rows[0];
                if (!row || !row.view || !list || !list.select) {
                    return JSON.stringify({ noRow: true, rows: rows.length });
                }
                list.select(row.view, {}, true);
                let footer = null;
                for (let i = 0; i < 30; i++) {
                    await new Promise((resolve) => setTimeout(resolve, 200));
                    const frame = document.querySelector('[name="sandbox"]');
                    const doc = frame && frame.contentDocument;
                    footer = doc && doc.querySelector("#smart-rss-content-footer");
                    if (footer && footer.querySelector("a") && footer.querySelector("a").getAttribute("href")) {
                        break;
                    }
                }
                if (!footer) {
                    return JSON.stringify({ noFooter: true });
                }
                const link = footer.querySelector("a");
                return JSON.stringify({
                    children: footer.children.length,
                    tags: Array.from(footer.children).map((el) => el.tagName + "#" + el.id),
                    text: footer.textContent.trim(),
                    href: link ? String(link.getAttribute("href")).slice(0, 40) : null,
                    urlDiv: !!footer.querySelector("#full-article-url")
                });
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        if (state.noRow || state.noFooter) {
            return { ok: false, detail: `article did not open: ${JSON.stringify(state)}` };
        }
        const ok = state.children === 1 && state.tags[0] === "A#smart-rss-url" && !state.urlDiv && state.text.length < 40;
        return {
            ok,
            detail: `children ${state.children} (${(state.tags || []).join(",")}); text "${state.text}"; link ${state.href}; URL block: ${state.urlDiv ? "present" : "absent"}`
        };
    });

    add("custom CSS reaches the article", async () => {
        const context = await reader();
        // userStyle applies when the article frame loads, so the check sets the
        // value, reloads the reader and only then measures the rendered article.
        const previous = await bidi.evalIn(
            context,
            `JSON.stringify(bg.settings.get("userStyle") || "")`
        );
        await bidi.evalIn(
            context,
            `(async () => {
                bg.settings.save("userStyle", "body { letter-spacing: 3px; }");
                return JSON.stringify({ saved: true });
            })()`
        );
        await bidi.reload(context);
        await waitFor(
            bidi,
            context,
            `JSON.stringify({ ready: !!(window.app && window.app.articles) })`,
            25000
        );
        const state = await bidi.evalIn(
            context,
            `(async () => {
                if (!document.querySelectorAll(".articles-list-item").length) {
                    const feedList = document.querySelector("#feed-list").view;
                    const feedRow = document.querySelector("#feeds .source");
                    if (feedList && feedList.select && feedRow && feedRow.view) {
                        feedList.select(feedRow.view, {}, true);
                    }
                }
                for (let i = 0; i < 40; i++) {
                    if (document.querySelectorAll(".articles-list-item").length) { break; }
                    await new Promise((resolve) => setTimeout(resolve, 250));
                }
                const rows = Array.from(document.querySelectorAll(".articles-list-item"));
                const list = window.app && window.app.articles && window.app.articles.articleList;
                const withText = rows.find((el) => {
                    const model = el.view && el.view.model;
                    return model && String(model.get("content") || "").length > 200;
                }) || rows[0];
                if (withText && list && list.select) {
                    list.select(withText.view, {}, true);
                }
                let spacing = null;
                let styleText = null;
                for (let i = 0; i < 30; i++) {
                    await new Promise((resolve) => setTimeout(resolve, 250));
                    const frame = document.querySelector('[name="sandbox"]');
                    const doc = frame && frame.contentDocument;
                    if (!doc || !doc.body) { continue; }
                    spacing = doc.defaultView.getComputedStyle(doc.body).letterSpacing;
                    const node = doc.querySelector("[data-custom-style]");
                    styleText = node ? node.textContent : null;
                    if (spacing === "3px") { break; }
                }
                return JSON.stringify({ spacing, styleText, rows: rows.length });
            })()`
        );
        const restore = await bidi.evalIn(
            context,
            `(async () => {
                bg.settings.save("userStyle", ${JSON.stringify(previous)});
                return JSON.stringify({ restored: true });
            })()`
        );
        await bidi.reload(context);
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        return {
            ok: state.spacing === "3px" && /letter-spacing/.test(state.styleText || ""),
            detail: `letter-spacing in the article: ${state.spacing}; in <style>: "${String(state.styleText || "").slice(0, 40)}"; rows ${state.rows}`
        };
    });

    add("cache: 304 is a successful revalidation, not an error", async () => {
        // The browser answers conditional requests by itself, but a 304 without
        // a cached body still reaches onLoad. Feed a fake transport to the real
        // worker and check both sides of the rule: 304 clears errorCount, 500
        // still raises it.
        const context = await reader();
        // Runs after checks that reload the reader: wait until the background
        // page is reachable again before touching `bg`.
        await waitFor(bidi, context, `JSON.stringify({ ok: !!(window.bg && window.bg.loader) })`, 20000);
        const state = await bidi.evalIn(
            context,
            `(async () => {
                const Native = bg.XMLHttpRequest;
                const tag = 'smoke304-' + Date.now();
                const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                const waitIdle = async () => {
                    const started = Date.now();
                    while (Date.now() - started < 20000) {
                        await sleep(250);
                        if (!bg.loader.loading && bg.loader.sourcesLoading.length === 0) { return true; }
                    }
                    return false;
                };
                const runCase = (status, errorCount) => {
                    bg.XMLHttpRequest = class {
                        constructor() { this.status = 0; this.responseText = ''; this.responseURL = ''; }
                        open(method, url) { this.url = url; }
                        setRequestHeader() {}
                        send() {
                            setTimeout(() => {
                                this.status = status;
                                this.responseText = '';
                                this.responseURL = this.url;
                                if (this.onload) { this.onload(); }
                            }, 0);
                        }
                    };
                    const id = tag + '-' + status;
                    const source = bg.sources.add({ id: id, title: 'case ' + status, url: 'https://example.invalid/case-' + status, updateEvery: 0, folderID: 0, errorCount: errorCount });
                    bg.loader.download(source);
                    return id;
                };
                try {
                    const id304 = runCase(304, 2);
                    const settled304 = await waitIdle();
                    const s304 = bg.sources.get(id304);
                    const first = { settled: settled304, status: s304.get('lastStatus'), errorCount: s304.get('errorCount'), lastChecked: !!s304.get('lastChecked') };

                    const id500 = runCase(500, 0);
                    const settled500 = await waitIdle();
                    const s500 = bg.sources.get(id500);
                    const second = { settled: settled500, status: s500.get('lastStatus'), errorCount: s500.get('errorCount') };

                    s304.destroy();
                    s500.destroy();
                    return JSON.stringify({ first: first, second: second });
                } finally {
                    bg.XMLHttpRequest = Native;
                }
            })()`
        );
        if (!state || state.__exception) {
            return { ok: false, detail: JSON.stringify(state) };
        }
        const ok =
            state.first.settled &&
            state.first.status === 304 &&
            state.first.errorCount === 0 &&
            state.first.lastChecked &&
            state.second.settled &&
            state.second.status === 500 &&
            state.second.errorCount > 0;
        return {
            ok,
            detail: `304: status ${state.first.status}, errors ${state.first.errorCount}, lastChecked ${state.first.lastChecked}; 500: status ${state.second.status}, errors ${state.second.errorCount}`
        };
    });

    add("console: no unhandled exceptions", async () => {
        const bad = (bidi.logs || []).filter(
            (entry) =>
                /Uncaught|TypeError|ReferenceError|is not defined|is not a function|is undefined|can't access property/.test(entry.text) &&
                !/NetworkError|NS_ERROR|XMLHttpRequest|Content Security Policy/.test(entry.text)
        );
        return {
            ok: bad.length === 0,
            detail: bad.length
                ? bad.slice(0, 3).map((entry) => entry.text.slice(0, 140)).join(" | ")
                : `log entries: ${(bidi.logs || []).length}`
        };
    });

    return checks;
};

module.exports.waitFor = waitFor;
