define(["../app/staticdb/actions", "staticdb/shortcuts", "modules/themes", "helpers/safeHtml"], function (
    actions,
    shortcuts,
    themes,
    safeHtml
) {
    /**
     * Drops `user:password@` from a feed URL.
     * A backup should not carry credentials, and an inline one is the easiest
     * way for them to slip into an OPML or .smart file unnoticed.
     */
    function stripUrlCredentials(url) {
        const value = String(url || "");
        try {
            const parsed = new URL(value);
            if (!parsed.username && !parsed.password) {
                return value;
            }
            parsed.username = "";
            parsed.password = "";
            return parsed.toString();
        } catch (error) {
            return value; // not a parseable URL - leave it as the user typed it
        }
    }

    function decodeHTML(str = "") {
        // getAttribute() returns null for a missing attribute, and the default
        // parameter only covers undefined.
        if (str === null || str === undefined) {
            return "";
        }
        let map = { gt: ">", lt: "<", amp: "&", quot: '"' };
        return str.replace(
            /&(#(?:x[0-9a-f]+|\d+)|[a-z]+);?/gim,
            function ($0, $1) {
                if ($1[0] === "#") {
                    return String.fromCharCode(
                        $1[1].toLowerCase() === "x"
                            ? parseInt($1.substr(2), 16)
                            : parseInt($1.substr(1), 10)
                    );
                } else {
                    return Object.prototype.hasOwnProperty.call(map, $1) ? map[$1] : $0;
                }
            }
        );
    }

    JSON.safeParse = function (str) {
        try {
            return JSON.parse(str);
        } catch (e) {
            return null;
        }
    };

    /**
     * Theme manager: two radio groups, one per mode. Picking a palette both
     * remembers it for that mode and activates it right away - the reader
     * applies the change through the usual "change:theme" subscription.
     */
    function renderThemeManager() {
        const host = document.querySelector("#theme-list");
        if (!host) {
            return;
        }
        const active = bg.settings.get("theme") || themes.defaultId;
        const picked = {
            light: bg.settings.get("themeLight") || "frost",
            dark: bg.settings.get("themeDark") || "coal",
        };
        host.textContent = "";

        ["light", "dark"].forEach((mode) => {
            const group = document.createElement("fieldset");
            group.className = "theme-group";
            group.dataset.mode = mode;

            const legend = document.createElement("legend");
            legend.textContent = mode === "light" ? "Light theme" : "Dark theme";
            group.appendChild(legend);

            themes.list
                .filter((theme) => theme.mode === mode)
                .forEach((theme) => {
                    const row = document.createElement("label");
                    row.className = "theme-option";
                    row.dataset.themeId = theme.id;

                    const input = document.createElement("input");
                    input.type = "radio";
                    input.name = "theme-" + mode;
                    input.value = theme.id;
                    input.checked = picked[mode] === theme.id;

                    const swatches = document.createElement("span");
                    swatches.className = "theme-swatches";
                    theme.swatches.forEach((color) => {
                        const chip = document.createElement("span");
                        chip.style.background = color;
                        swatches.appendChild(chip);
                    });

                    const name = document.createElement("span");
                    name.className = "theme-name";
                    name.textContent = theme.name;

                    const state = document.createElement("span");
                    state.className = "theme-state";
                    state.textContent = theme.id === active ? "in use" : "";

                    input.addEventListener("change", () => {
                        const key = mode === "light" ? "themeLight" : "themeDark";
                        bg.settings.save(key, theme.id);
                        bg.settings.save("theme", theme.id);
                        renderThemeManager();
                    });

                    row.appendChild(input);
                    row.appendChild(swatches);
                    row.appendChild(name);
                    row.appendChild(state);
                    group.appendChild(row);
                });

            host.appendChild(group);
        });
    }

    const PANEL_FALLBACK = "appearance";

    /**
     * Variant A layout: a sidebar switches one panel at a time. Panels stay in
     * the DOM the whole time, so every input keeps its id and its listeners -
     * the switch only toggles `hidden`.
     */
    function showPanel(id) {
        const panels = [...document.querySelectorAll(".panel")];
        if (!panels.length) {
            return;
        }
        const known = panels.some((panel) => panel.dataset.panel === id);
        const target = known ? id : PANEL_FALLBACK;
        panels.forEach((panel) => {
            panel.hidden = panel.dataset.panel !== target;
        });
        document.querySelectorAll(".side-item").forEach((item) => {
            item.classList.toggle("current", item.dataset.go === target);
        });
        if (location.hash.slice(1) !== target) {
            history.replaceState(null, "", "#" + target);
        }
    }

    function clearSearch() {
        document.querySelectorAll("#panels .hidden").forEach((el) => {
            el.classList.remove("hidden");
        });
    }

    /**
     * Search filters rows across every panel at once: hiding whole panels would
     * make "where is this setting" worse than the thing the search is for.
     */
    function applySearch(rawQuery) {
        const query = String(rawQuery || "").trim().toLowerCase();
        if (!query) {
            clearSearch();
            showPanel(location.hash.slice(1));
            return;
        }
        document.querySelectorAll("#panels .panel").forEach((panel) => {
            let matches = 0;
            const items = [...panel.querySelectorAll("label, .theme-block, .adv-row")];
            items.forEach((item) => {
                const hit = item.textContent.toLowerCase().includes(query);
                item.classList.toggle("hidden", !hit);
                if (hit) {
                    matches += 1;
                }
            });
            [...panel.querySelectorAll(".settings-group")].forEach((group) => {
                const visible = [...group.querySelectorAll("label, .theme-block")].some(
                    (item) => !item.classList.contains("hidden")
                );
                group.classList.toggle("hidden", !visible);
            });
            [...panel.querySelectorAll(".section-header")].forEach((header) => {
                header.classList.toggle("hidden", matches === 0);
            });
            panel.hidden = matches === 0;
        });
        document.querySelectorAll(".side-item").forEach((item) => {
            item.classList.remove("current");
        });
    }

    const BOOLEAN_SELECT = "select[id]";

    /**
     * Boolean settings were a two-item dropdown; a switch says "on/off" at a
     * glance and gives one obvious control instead of a menu with two entries.
     *
     * The <select> stays in the DOM (hidden): saving, migration and every
     * listener keep working as before - the switch only mirrors its state into
     * the select and fires the same `change` event the old control did.
     */
    function enhanceBooleanSelects() {
        [...document.querySelectorAll(BOOLEAN_SELECT)].forEach((select) => {
            const values = [...select.options].map((option) => option.value);
            if (
                select.dataset.switched ||
                values.length !== 2 ||
                !values.includes("true") ||
                !values.includes("false")
            ) {
                return; // tri-state and list settings keep their dropdown
            }
            select.dataset.switched = "1";
            select.classList.add("switch-source");
            select.tabIndex = -1;

            const box = document.createElement("input");
            box.type = "checkbox";
            box.className = "switch";
            box.setAttribute("role", "switch");
            box.checked = select.value === "true";
            box.addEventListener("change", () => {
                select.value = box.checked ? "true" : "false";
                select.dispatchEvent(new Event("change", { bubbles: true }));
            });
            select.addEventListener("change", () => {
                const next = select.value === "true";
                if (box.checked !== next) {
                    box.checked = next;
                }
            });
            select.parentNode.insertBefore(box, select);
        });
    }

    /**
     * File inputs are visually replaced by a button-shaped label, so the name
     * of the chosen file has to be mirrored into the label by hand.
     */
    function initFileInputs() {
        [...document.querySelectorAll(".io-tile input[type=file], .io-file input[type=file]")].forEach((input) => {
            input.addEventListener("change", () => {
                const picked = input.files && input.files[0];
                const label = input.closest(".io-tile, .io-file");
                const name = label && label.querySelector(".io-file-name");
                if (name) {
                    name.textContent = picked ? picked.name : "No file selected";
                    name.title = picked ? picked.name : "";
                }
            });
        });
    }

    function initSettingsLayout() {
        const items = [...document.querySelectorAll(".side-item")];
        if (!items.length) {
            return;
        }
        items.forEach((item) => {
            item.addEventListener("click", () => showPanel(item.dataset.go));
        });
        window.addEventListener("hashchange", () => showPanel(location.hash.slice(1)));
        const search = document.querySelector("#settings-search");
        if (search) {
            search.addEventListener("input", () => applySearch(search.value));
        }
        showPanel(location.hash.slice(1));
    }

    const documentReady = () => {
        document.documentElement.lang = (bg.settings && bg.settings.get("lang")) || "en";
        renderThemeManager();
        initSettingsLayout();
        initFileInputs();
        // Context lets bg.detachPage() match this listener to the options page
        // when its tab closes; without it the handler leaked onto the model.
        bg.settings.on("change:theme", renderThemeManager, {
            el: document.documentElement,
        });
        window.addEventListener("pagehide", () => {
            bg.detachPage(document);
        });
        if (typeof browser === "undefined") {
            const warning = document.querySelector(".ff-warning, .io-warning");
            if (warning) {
                warning.parentNode.removeChild(warning);
            }
        }
        const manifest = browser.runtime.getManifest();
        document.querySelector("#version").textContent =
            `${manifest.name || "Spindle"} ${manifest.version}`;
        if (typeof browser !== "undefined") {
            browser.runtime.getBrowserInfo().then((info) => {
                const line = document.querySelector("#browser-info");
                // Vendor is always Mozilla here; the long build id belongs in
                // the tooltip, not in a footer the user reads.
                line.textContent = `${info.name} ${info.version}`;
                line.title = `${info.vendor} ${info.name} ${info.version} (${info.buildID})`;
            });
        }

        [
            ...document.querySelectorAll(
                "select[id], input[type=number], input[type=range], textarea"
            ),
        ].forEach((item) => {
            const v = bg.settings.get(item.id);
            if (item.querySelector('option[value="true"]')) {
                item.value = v ? "true" : "false";
            } else {
                item.value = v;
            }
            if (item.type === "number") {
                item.addEventListener("input", handleChange);
            } else {
                item.addEventListener("change", handleChange);
            }
        });

        [...document.querySelectorAll("input[type=checkbox]")].forEach(
            (item) => {
                item.checked = bg.getBoolean(item.id);
                item.addEventListener("change", handleCheck);
            }
        );

        document.querySelector("#useSound").addEventListener("change", () => {
            bg.loader.playNotificationSound();
        });

        document
            .querySelector("#default-sound")
            .addEventListener("change", handleDefaultSound);
        document
            .querySelector("#suggest-style")
            .addEventListener("click", handleSuggestStyle);
        document
            .querySelector("#reset-style")
            .addEventListener("click", handleResetStyle);
        // Delegated on purpose: the export section is rebuilt when the page
        // reloads its data, and listeners bound to the old buttons die with them.
        document.addEventListener("click", (event) => {
            const button = event.target.closest ? event.target.closest("button") : null;
            if (!button) {
                return;
            }
            if (button.id === "export-settings") {
                handleExportSettings();
            } else if (button.id === "export-smart") {
                handleExportSmart();
            } else if (button.id === "export-opml") {
                handleExportOPML();
            }
        });
        document
            .querySelector("#clear-settings")
            .addEventListener("click", handleClearSettings);
        document
            .querySelector("#clear-data")
            .addEventListener("click", handleClearData);
        document
            .querySelector("#clear-removed-storage")
            .addEventListener("click", handleClearDeletedStorage);
        document
            .querySelector("#clear-favicons")
            .addEventListener("click", handleClearFavicons);
        document
            .querySelector("#import-settings")
            .addEventListener("change", handleImportSettings);
        document
            .querySelector("#import-smart")
            .addEventListener("change", handleImportSmart);
        document
            .querySelector("#import-opml")
            .addEventListener("change", handleImportOPML);
        document.querySelector('[name="queries"]').value = bg.settings
            .get("queries")
            .join(",");

        document
            .querySelector('[name="queries"]')
            .addEventListener("change", handleChangeQueries);

        function handleChangeQueries(event) {
            const queries = event.target.value.split(",");
            bg.settings.save("queries", queries);
        }

        [...document.querySelectorAll("input[type=image]")].forEach(
            (element) => {
                element.addEventListener("click", handleLayoutChangeClick);
            }
        );

        const hotkeysElement = document.querySelector("#hotkeys");
        hotkeysElement.addEventListener("keydown", (event) => {
            const target = event.target;
            if (target.tagName !== "INPUT") {
                return true;
            }
            event.preventDefault();
            let shortcut = "";
            if (event.ctrlKey) {
                shortcut += "ctrl+";
            }
            if (event.altKey) {
                shortcut += "alt+";
            }
            if (event.shiftKey) {
                shortcut += "shift+";
            }

            if (event.keyCode > 46 && event.keyCode < 91) {
                shortcut += String.fromCharCode(event.keyCode).toLowerCase();
            } else if (event.keyCode in shortcuts.keys) {
                shortcut += shortcuts.keys[event.keyCode];
            } else {
                return;
            }
            target.value = shortcut;
            return false;
        });

        const saveHotkeys = () => {
            const hotkeysSettings = {};
            [...hotkeysElement.querySelectorAll("section")].forEach(
                (section) => {
                    const sectionSettings = {};
                    const sectionName = section.id;
                    [...section.querySelectorAll("label")].forEach((label) => {
                        const hotkey = label.querySelector("input").value;
                        const action = label.querySelector("select").value;
                        if (hotkey === "") {
                            return;
                        }
                        if (action === "") {
                            return;
                        }
                        sectionSettings[hotkey] = action;
                    });
                    hotkeysSettings[sectionName] = sectionSettings;
                }
            );
            bg.settings.save("hotkeys", hotkeysSettings);
        };
        let actionsMap = {};
        Object.entries(actions).forEach((obj) => {
            Object.entries(obj[1]).forEach((action) => {
                actionsMap[obj[0] + ":" + action[0]] =
                    obj[0] + ":" + action[1]["title"];
            });
        });

        const renderHotkeysBlock = () => {
            hotkeysElement.textContent = "";
            const resetHotkeysButton = document.createElement("button");
            resetHotkeysButton.classList.add("resetHotkeysButton");
            resetHotkeysButton.textContent = "Reset hotkeys";
            hotkeysElement.insertAdjacentElement(
                "beforeend",
                resetHotkeysButton
            );
            const hotkeys = bg.settings.get("hotkeys");
            let actionsMap = {};
            Object.entries(actions).forEach((obj) => {
                Object.entries(obj[1]).forEach((action) => {
                    actionsMap[obj[0] + ":" + action[0]] = action[1]["title"];
                });
            });

            for (const region in hotkeys) {
                if (Object.prototype.hasOwnProperty.call(hotkeys, region)) {
                    const regionElement = document.createElement("section");
                    regionElement.id = region;
                    const regionHeader = document.createElement("h3");
                    regionHeader.insertAdjacentText("afterbegin", region);
                    regionElement.insertAdjacentElement(
                        "afterbegin",
                        regionHeader
                    );

                    hotkeysElement.insertAdjacentElement(
                        "beforeend",
                        regionElement
                    );

                    const regionHotkeys = hotkeys[region];
                    const addHotkeyButton = document.createElement("button");
                    addHotkeyButton.textContent = "+";
                    addHotkeyButton.classList.add("addHotkeyButton");
                    regionElement.insertAdjacentElement(
                        "beforeend",
                        addHotkeyButton
                    );
                    for (const regionHotkey in regionHotkeys) {
                        addHotkeyToElement(
                            regionElement,
                            regionHotkey,
                            regionHotkeys[regionHotkey]
                        );
                    }
                }
            }
        };

        const hotkeyChangeHandler = (event) => {
            const target = event.target;
            if (
                target.classList.contains("actionHotkey") ||
                target.classList.contains("actionSelect")
            ) {
                saveHotkeys();
            }
        };

        hotkeysElement.addEventListener("change", hotkeyChangeHandler);
        hotkeysElement.addEventListener("keyup", hotkeyChangeHandler);
        hotkeysElement.addEventListener("click", (event) => {
            const target = event.target;
            if (target.classList.contains("addHotkeyButton")) {
                addHotkeyToElement(target.parentElement);
                return true;
            }
            if (target.classList.contains("removeHotkeyButton")) {
                target.parentElement.remove();
                saveHotkeys();
                return true;
            }
            if (target.classList.contains("resetHotkeysButton")) {
                if (
                    typeof browser === "undefined" ||
                    confirm(
                        "Resetting hotkeys will require extension reload, do you want to continue?"
                    )
                ) {
                    bg.settings.save("hotkeys", bg.settings.defaults.hotkeys);
                    if (typeof browser === "undefined") {
                        renderHotkeysBlock();
                        return true;
                    }
                    browser.runtime.reload();
                }
            }
            return true;
        });

        const addHotkeyToElement = (
            element,
            hotkeyString = "",
            actionString = ""
        ) => {
            const label = document.createElement("label");
            label.classList.add("web-content-select-label");

            const hotkey = document.createElement("input");
            hotkey.classList.add("actionHotkey");
            hotkey.value = hotkeyString;

            const actionSelect = document.createElement("select");
            actionSelect.classList.add("actionSelect");
            Object.entries(actionsMap).forEach((action) => {
                const actionOption = document.createElement("option");
                actionOption.value = action[0];
                actionOption.textContent = action[1] ? action[1] : action[0];
                actionSelect.insertAdjacentElement("beforeend", actionOption);
            });
            actionSelect.value = actionString;
            const removeHotkeyButton = document.createElement("button");
            removeHotkeyButton.classList.add("removeHotkeyButton");
            removeHotkeyButton.textContent = "-";

            label.insertAdjacentElement("beforeend", hotkey);
            label.insertAdjacentElement("beforeend", actionSelect);
            label.insertAdjacentElement("beforeend", removeHotkeyButton);
            element
                .querySelector(".addHotkeyButton")
                .insertAdjacentElement("beforebegin", label);
        };

        renderHotkeysBlock();
        handleLayoutChange(bg.settings.get("layout"));
    };

    if (document.readyState !== "loading") {
        documentReady();
        enhanceBooleanSelects();
    } else {
        document.addEventListener("DOMContentLoaded", () => {
            documentReady();
            enhanceBooleanSelects();
        });
    }

    function handleLayoutChangeClick(event) {
        const layout = event.currentTarget.value;
        handleLayoutChange(layout);
        bg.settings.save("layout", layout);
    }

    function handleLayoutChange(layout) {
        if (layout === "vertical") {
            document
                .querySelector("input[value=horizontal]")
                .setAttribute("src", "/images/layout_horizontal.png");
            document
                .querySelector("input[value=vertical]")
                .setAttribute("src", "/images/layout_vertical_selected.png");
        } else {
            document
                .querySelector("input[value=horizontal]")
                .setAttribute("src", "/images/layout_horizontal_selected.png");
            document
                .querySelector("input[value=vertical]")
                .setAttribute("src", "/images/layout_vertical.png");
        }
    }

    function handleResetStyle() {
        if (!confirm("Do you really want to reset style to default?")) {
            return;
        }
        document.querySelector("#userStyle").value = "";
        bg.settings.save("userStyle", "");
        browser.runtime.sendMessage({ action: "changeUserStyle" });
    }

    function handleSuggestStyle() {
        if (document.querySelector("#userStyle").value !== "") {
            if (
                !confirm(
                    "Do you really want to replace your current style with colors template?"
                )
            ) {
                return;
            }
        }
        const defaultStyle = bg.settings.get("defaultStyle");
        document.querySelector("#userStyle").value = defaultStyle;
        bg.settings.save("userStyle", defaultStyle);
        browser.runtime.sendMessage({ action: "changeUserStyle" });
    }

    function handleChange(event) {
        const target = event.target;
        let v = target.value;
        if (target.value === "true") {
            v = true;
        }
        if (target.value === "false") {
            v = false;
        }
        bg.settings.save(target.id, v);
        if (target.id === "userStyle") {
            browser.runtime.sendMessage({ action: "changeUserStyle" });
        }
    }

    function handleCheck(event) {
        const target = event.target;
        bg.settings.save(target.id, target.checked);
    }

    function handleDefaultSound(event) {
        const file = event.currentTarget.files[0];
        if (!file || file.size === 0) {
            return;
        }

        if (!file.type.match(/audio.*/)) {
            alert("Please select audio file!");
            return;
        }

        if (file.size > 500000) {
            alert("Please use file smaller than 500kB!");
            return;
        }

        const reader = new FileReader();
        reader.onload = function () {
            bg.settings.save("defaultSound", this.result);
        };

        reader.readAsDataURL(file);
    }

    function handleExportSmart() {
        const smartExportStatus = document.querySelector("#smart-exported");
        const credentialFields = ["username", "password"];
        const data = {
            folders: bg.folders.toJSON(),
            // Basic-auth credentials are not part of a backup: they are stored
            // obfuscated (ROT13), so a backup file would hand them out in clear.
            sources: bg.sources.toJSON().map((source) => {
                const sanitized = Object.assign({}, source);
                credentialFields.forEach((field) => delete sanitized[field]);
                sanitized.url = stripUrlCredentials(sanitized.url);
                sanitized.base = stripUrlCredentials(sanitized.base);
                return sanitized;
            }),
            items: bg.items.toJSON(),
        };

        smartExportStatus.setAttribute("href", "#");
        smartExportStatus.removeAttribute("download");
        smartExportStatus.textContent = "Exporting, please wait";

        setTimeout(() => {
            const expr = new Blob([JSON.stringify(data)]);
            smartExportStatus.setAttribute("href", URL.createObjectURL(expr));
            smartExportStatus.setAttribute("download", "exported-rss.smart");
            smartExportStatus.textContent = "Click to download exported data";
        }, 20);
    }

    function handleExportSettings() {
        const settingsExportStatus =
            document.querySelector("#settings-exported");
        const data = {
            settings: bg.settings.toJSON(),
        };

        settingsExportStatus.setAttribute("href", "#");
        settingsExportStatus.removeAttribute("download");
        settingsExportStatus.textContent = "Exporting, please wait";

        setTimeout(() => {
            const expr = new Blob([JSON.stringify(data)]);
            settingsExportStatus.setAttribute(
                "href",
                URL.createObjectURL(expr)
            );
            settingsExportStatus.setAttribute("download", "settings.smart");
            settingsExportStatus.textContent =
                "Click to download exported data";
        }, 20);
    }

    function handleExportOPML() {
        function addFolder(doc, title, id) {
            const folder = doc.createElement("outline");
            // No pre-escaping: setAttribute stores the raw value and the XML
            // serialiser escapes it once. escapeHtml() here produced "&amp;amp;".
            folder.setAttribute("text", title);
            folder.setAttribute("title", title);
            folder.setAttribute("id", id);
            return folder;
        }

        function addSource(doc, title, url) {
            const source = doc.createElement("outline");
            source.setAttribute("text", title);
            source.setAttribute("title", title);
            source.setAttribute("type", "rss");
            source.setAttribute("xmlUrl", stripUrlCredentials(url));
            return source;
        }

        function addLine(doc, to, ctn = "\n\t") {
            const line = doc.createTextNode(ctn);
            to.appendChild(line);
        }

        const opmlExportStatus = document.querySelector("#opml-exported");

        opmlExportStatus.setAttribute("href", "#");
        opmlExportStatus.removeAttribute("download");
        opmlExportStatus.textContent = "Exporting, please wait";

        const start =
            '<?xml version="1.0" encoding="utf-8"?>\n<opml version="1.0">\n<head>\n\t<title>Newsfeeds exported from Spindle</title>\n</head>\n<body>';
        const end = "\n</body>\n</opml>";

        const parser = new DOMParser();
        const doc = parser.parseFromString(start + end, "application/xml");

        setTimeout(() => {
            const body = doc.querySelector("body");

            bg.folders.forEach((folder) => {
                addLine(doc, body);
                body.appendChild(
                    addFolder(doc, folder.get("title"), folder.get("id"))
                );
            });

            bg.sources.forEach((source) => {
                if (source.get("folderID")) {
                    const folder = body.querySelector(
                        '[id="' + source.get("folderID") + '"]'
                    );
                    if (folder) {
                        addLine(doc, folder, "\n\t\t");
                        folder.appendChild(
                            addSource(
                                doc,
                                source.get("title"),
                                source.get("url")
                            )
                        );
                    } else {
                        addLine(doc, body);
                        body.appendChild(
                            addSource(
                                doc,
                                source.get("title"),
                                source.get("url")
                            )
                        );
                    }
                } else {
                    addLine(doc, body);
                    body.appendChild(
                        addSource(doc, source.get("title"), source.get("url"))
                    );
                }
            });

            const folders = body.querySelectorAll("[id]");
            [...folders].forEach((folder) => {
                folder.removeAttribute("id");
            });

            const expr = new Blob([new XMLSerializer().serializeToString(doc)]);
            opmlExportStatus.setAttribute("href", URL.createObjectURL(expr));
            opmlExportStatus.setAttribute("download", "exported-rss.opml");
            opmlExportStatus.textContent = "Click to download exported data";
        }, 20);
    }

    function handleImportSettings(event) {
        const settingsImportStatus =
            document.querySelector("#settings-imported");
        const file = event.target.files[0];
        if (!file || file.size === 0) {
            settingsImportStatus.textContent = "Wrong file";
            return;
        }
        settingsImportStatus.textContent = "Loading & parsing file";

        const reader = new FileReader();
        reader.onload = function () {
            const data = JSON.safeParse(this.result);

            if (!data || !data.settings) {
                settingsImportStatus.textContent = "Wrong file";
                return;
            }

            settingsImportStatus.textContent = "Importing, please wait!";

            const worker = new Worker("scripts/options/worker.js");
            worker.onmessage = function (message) {
                if (message.data.action === "finished-settings") {
                    settingsImportStatus.textContent =
                        "Loading data to memory!";
                    bg.fetchAll().then(function () {
                        if (typeof browser !== "undefined") {
                            browser.runtime.reload();
                        }
                        bg.info.refreshSpecialCounters();
                        settingsImportStatus.textContent =
                            "Import fully completed!";
                        bg.loader.downloadAll(true);
                    });
                } else if (message.data.action === "message-settings") {
                    settingsImportStatus.textContent = message.data.value;
                } else if (message.data.action === "error") {
                    settingsImportStatus.textContent = message.data.value;
                }
            };
            worker.postMessage({ action: "settings", value: data });

            worker.onerror = function (error) {
                alert("Importing error: " + error.message);
            };
        };
        // The old Chrome branch called browser.* while browser was undefined.
        // This is a Firefox extension; `browser` is always there.
        reader.readAsText(file);
    }

    function handleImportSmart(event) {
        const smartImportStatus = document.querySelector("#smart-imported");
        const file = event.target.files[0];
        if (!file || file.size === 0) {
            smartImportStatus.textContent = "Wrong file";
            return;
        }
        smartImportStatus.textContent = "Loading & parsing file";

        const reader = new FileReader();
        reader.onload = function () {
            const data = JSON.safeParse(this.result);

            const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

            // A file can be an object with truthy but malformed collections
            // (`sources: {}`) and can carry entries like `null` or `{}` without
            // an id. The worker clears the stores before reading `length` and
            // before IndexedDB rejects a bad key, so validate the shapes here,
            // while nothing is lost yet.
            if (
                !data ||
                !Array.isArray(data.items) ||
                !Array.isArray(data.sources) ||
                (data.folders !== undefined && !Array.isArray(data.folders)) ||
                (!data.items.length && !data.sources.length) ||
                !data.sources.every((entry) => isRecord(entry)) ||
                !data.items.every((entry) => isRecord(entry)) ||
                (data.folders !== undefined && !data.folders.every((entry) => isRecord(entry)))
            ) {
                smartImportStatus.textContent = "Wrong file";
                return;
            }

            smartImportStatus.textContent = "Importing, please wait!";

            const worker = new Worker("scripts/options/worker.js");
            worker.onmessage = function (message) {
                if (message.data.action === "finished") {
                    smartImportStatus.textContent = "Loading data to memory!";
                    bg.fetchAll().then(function () {
                        if (typeof browser !== "undefined") {
                            browser.runtime.reload();
                        }
                        bg.info.refreshSpecialCounters();
                        smartImportStatus.textContent =
                            "Import fully completed!";
                        bg.loader.downloadAll(true);
                    });
                } else if (message.data.action === "message") {
                    smartImportStatus.textContent = message.data.value;
                } else if (message.data.action === "error") {
                    smartImportStatus.textContent = message.data.value;
                }
            };
            worker.postMessage({ action: "file-content", value: data });

            worker.onerror = function (error) {
                alert("Importing error: " + error.message);
            };
        };
        // The old Chrome branch called browser.* while browser was undefined.
        // This is a Firefox extension; `browser` is always there.
        reader.readAsText(file);
    }

    function handleImportOPML(event) {
        const opmlImportStatus = document.querySelector("#opml-imported");
        const file = event.target.files[0];
        if (!file || file.size === 0) {
            opmlImportStatus.textContent = "Wrong file";
            return;
        }

        opmlImportStatus.textContent = "Importing, please wait!";

        const reader = new FileReader();
        reader.onload = function () {
            const parser = new DOMParser();
            const doc = parser.parseFromString(this.result, "application/xml");

            if (!doc || doc.querySelector("parsererror")) {
                opmlImportStatus.textContent = "Wrong file";
                return;
            }

            const feeds = doc.querySelectorAll(
                "body > outline[text], body > outline[title]"
            );

            let imported = 0;
            // Folders created with wait:true earlier in this same import are not
            // in bg.folders yet, so findWhere missed them and two same-title
            // groups produced two folders.
            const folderByTitle = new Map();

            [...feeds].forEach((feed) => {
                if (!feed.hasAttribute("xmlUrl")) {
                    // Validate children and the folder title BEFORE creating the
                    // folder: an all-invalid group used to leave an empty folder
                    // behind, and blank titles collided with each other.
                    const folderTitle = decodeHTML(
                        feed.getAttribute("title") || feed.getAttribute("text") || ""
                    );
                    const subFeeds = [...feed.querySelectorAll("outline[xmlUrl]")]
                        .map((subFeed) => ({
                            url: safeHtml.safeUrl(decodeHTML(subFeed.getAttribute("xmlUrl") || "")),
                            title: decodeHTML(
                                subFeed.getAttribute("title") ||
                                    subFeed.getAttribute("text") ||
                                    subFeed.getAttribute("xmlUrl") ||
                                    ""
                            ),
                        }))
                        .filter((subFeed) => /^https?:\/\//i.test(subFeed.url));

                    if (!folderTitle || !subFeeds.length) {
                        return;
                    }

                    const duplicate =
                        folderByTitle.get(folderTitle) ||
                        bg.folders.findWhere({
                            title: folderTitle,
                        });

                    const folder =
                        duplicate ||
                        bg.folders.create(
                            {
                                title: folderTitle,
                            },
                            { wait: true }
                        );
                    folderByTitle.set(folderTitle, folder);
                    const folderId = folder.get("id");

                    subFeeds.forEach((subFeed) => {
                        if (
                            bg.sources.findWhere({
                                url: subFeed.url,
                            })
                        ) {
                            return;
                        }
                        imported++;
                        bg.sources.create(
                            {
                                title: subFeed.title,
                                url: subFeed.url,
                                updateEvery: -1,
                                folderID: folderId,
                            },
                            { wait: true }
                        );
                    });
                } else {
                    const feedUrl = safeHtml.safeUrl(
                        decodeHTML(feed.getAttribute("xmlUrl") || "")
                    );
                    if (!/^https?:\/\//i.test(feedUrl)) {
                        return;
                    }
                    if (
                        bg.sources.findWhere({
                            url: feedUrl,
                        })
                    ) {
                        return;
                    }
                    imported++;
                    bg.sources.create(
                        {
                            title: decodeHTML(
                                feed.getAttribute("title") ||
                                    feed.getAttribute("text") ||
                                    feedUrl
                            ),
                            url: feedUrl,
                            updateEvery: -1,
                        },
                        { wait: true }
                    );
                }
            });

            opmlImportStatus.textContent = imported
                ? "Import completed!"
                : "No feeds found";

            if (imported) {
                setTimeout(function () {
                    bg.loader.downloadAll(true);
                }, 10);
            }
        };

        reader.readAsText(file);
    }

    function handleClearSettings() {
        if (!confirm("Do you really want to remove all extension settings?")) {
            return;
        }
        const request = indexedDB.open("backbone-indexeddb", 4);
        request.addEventListener("success", function () {
            const db = this.result;
            const transaction = db.transaction(
                ["settings-backbone"],
                "readwrite"
            );
            const settings = transaction.objectStore("settings-backbone");
            const reboot = () => {
                browser.alarms.clearAll();
                browser.runtime.reload();
            };
            // Reload only after the clear committed: calling it right after
            // clear() raced the transaction and could reboot with the old rows.
            settings.clear();
            transaction.oncomplete = () => setTimeout(reboot, 50);
            transaction.onerror = () => setTimeout(reboot, 50);
            transaction.onabort = () => setTimeout(reboot, 50);
        });
    }

    function handleClearData() {
        if (!confirm("Do you really want to remove all extension data?")) {
            return;
        }

        const reboot = () => {
            localStorage.clear();
            browser.alarms.clearAll();
            browser.runtime.reload();
        };

        // Background collections keep their IndexedDB connections open, and an
        // open connection makes deleteDatabase BLOCK forever. Close them first,
        // otherwise the reboot timer is the only "success" path.
        ["settings", "folders", "sources", "items", "toolbars"].forEach((name) => {
            try {
                const collection = bg[name];
                const store = collection && collection.indexedDB;
                if (store && store.db) {
                    store.db.close();
                }
            } catch (error) {
                // already closed or a dead proxy - nothing to release
            }
        });

        const request = bg.indexedDB.deleteDatabase("backbone-indexeddb");
        // Wait for the delete to finish; the old code reloaded synchronously
        // and the wipe could lose the race with the open connections.
        request.onsuccess = () => setTimeout(reboot, 50);
        request.onerror = () => setTimeout(reboot, 50);
        request.onblocked = () => setTimeout(reboot, 500);
    }

    function handleClearDeletedStorage() {
        if (
            !confirm(
                "Do you really want to remove deleted articles metadata? This may cause some of them to appear again"
            )
        ) {
            return;
        }

        bg.items
            .where({
                deleted: true,
            })
            .forEach((item) => item.destroy());

        // destroy() persists asynchronously; the old code reloaded in the same
        // tick and the deletes could be lost. Give the puts a moment to land.
        setTimeout(() => {
            alert("Done,extension will reboot now");
            browser.runtime.reload();
        }, 300);
    }

    function handleClearFavicons() {
        if (!confirm("Do you really want to remove all favicons?")) {
            return;
        }

        bg.sources.toArray().forEach((source) => {
            source.save({
                favicon: "/images/feed.png",
                faviconExpires: 0,
            });
        });
        alert("Done");
    }
});
