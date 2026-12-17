/**
 * @module App
 */
define([
    "controllers/comm",
    "layouts/Layout",
    "collections/Actions",
    "layouts/FeedsLayout",
    "layouts/ArticlesLayout",
    "layouts/ContentLayout",
    "staticdb/shortcuts",
    "modules/themes",
], function (
    comm,
    Layout,
    Actions,
    FeedsLayout,
    ArticlesLayout,
    ContentLayout,
    shortcuts,
    themes
) {
    document.documentElement.lang = (typeof bg !== "undefined" && bg.settings ? bg.settings.get("lang") : null) || "en";

    function applyUiFontSize() {
        const size =
            (typeof bg !== "undefined" && bg.settings ? bg.settings.get("uiFontSize") : 100) || 100;
        document.documentElement.style.fontSize = size + "%";
        // The article iframe is a separate document and has to be told again.
        applyArticleFontSize();
    }

    function applyArticleFontSize() {
        if (window.app && app.content && app.content.content && app.content.content.applyArticleFontSize) {
            app.content.content.applyArticleFontSize();
        }
    }

    /**
     * The article list has its own scale: the UI setting covers toolbars and
     * sidebars, but a dense list of headlines is read at its own size.
     */
    function applyListFontSize() {
        const size =
            (typeof bg !== "undefined" && bg.settings ? bg.settings.get("listFontSize") : 100) || 100;
        document.documentElement.style.setProperty("--list-font-size", size + "%");
    }

    applyUiFontSize();
    applyListFontSize();

    document.addEventListener("contextmenu", function (event) {
        if (
            !event.target.matches("#content header, #content header *, input")
        ) {
            event.preventDefault();
        }
    });

    browser.runtime.onMessage.addListener(onMessage);

    function changeUserStyle() {
        const userStyle = bg.settings.get("userStyle");
        document.querySelector("[data-custom-style]").textContent = userStyle;
        const frame = document.querySelector('[name="sandbox"]');
        if (!frame) {
            return;
        }
        const customStyleTag = frame.contentDocument.querySelector(
            "[data-custom-style]"
        );
        if (!customStyleTag) {
            return;
        }
        customStyleTag.textContent = userStyle;
    }

    /**
     * The theme is a set of the same photonic variables main.css paints with,
     * so one call re-colours the whole reader. The article lives in an iframe,
     * which is a separate document with its own copy of those variables.
     */
    function currentThemeId() {
        return (typeof bg !== "undefined" && bg.settings && bg.settings.get("theme")) || themes.defaultId;
    }

    function applyTheme() {
        themes.apply(document, currentThemeId());
        const frame = document.querySelector('[name="sandbox"]');
        if (frame && frame.contentDocument && frame.contentDocument.documentElement) {
            themes.apply(frame.contentDocument, currentThemeId());
        }
    }

    function changeInvertColors() {
        // Kept as a name the rest of the code may still call: inverting is gone,
        // themes replace it.
        applyTheme();
    }

    function onMessage(message) {
        if (message.action === "changeUserStyle") {
            changeUserStyle();
        }
        if (message.action === "changeInvertColors") {
            changeInvertColors();
        }
    }

    function applyStylesToSandbox() {
        const baseStylePath = browser.runtime.getURL("styles/main.css");

        const frame = document.querySelector('[name="sandbox"]');
        if (!frame) {
            return;
        }

        const baseStyleTag =
            frame.contentDocument.querySelector("[data-base-style]");
        if (baseStyleTag) {
            baseStyleTag.setAttribute("href", baseStylePath);
        }

        const darkStylePath = browser.runtime.getURL("styles/dark.css");
        const darkStyleTag =
            frame.contentDocument.querySelector("[data-dark-style]");
        if (darkStyleTag) {
            darkStyleTag.setAttribute("href", darkStylePath);
        }

        // A freshly loaded frame starts with the default palette: re-apply ours.
        applyTheme();
        // The article frame keeps one document for the whole session and is
        // re-filled on every click, so this is only a safety net for a frame
        // that navigates on its own (see SandboxView).
        if (!frame.dataset.themeHooked) {
            frame.dataset.themeHooked = "1";
            frame.addEventListener("load", applyTheme);
        }
    }

    const app = (window.app = new (Layout.extend({
        el: "body",
        fixURL: function (url) {
            return url.search(/[a-z]+:\/\//) === -1 ? "https://" + url : url;
        },
        events: {
            mousedown: "handleMouseDown",
        },
        initialize: function () {
            this.actions = new Actions();

            window.addEventListener("blur", (event) => {
                this.hideContextMenus();
                if (event.target instanceof window.Window) {
                    comm.trigger("stop-blur");
                }
            });

            bg.settings.on("change:layout", this.handleLayoutChange, this);
            // Contexts are required for detachPage to recognise the page: a
            // handler without a context can't be matched to the closed tab.
            bg.settings.on("change:theme", applyTheme, this);
            bg.settings.on("change:listFontSize", applyListFontSize, this);
            bg.settings.on("change:uiFontSize", applyUiFontSize, this);
            bg.settings.on("change:articleFontSize", applyArticleFontSize, this);
            bg.sources.on("clear-events", this.handleClearEvents, this);
            applyTheme();
        },
        handleClearEvents: function (id) {
            if (!window || id === tabID) {
                bg.settings.off("change:layout", this.handleLayoutChange, this);
                bg.settings.off("change:theme", applyTheme, this);
                bg.settings.off("change:listFontSize", applyListFontSize, this);
                bg.settings.off("change:uiFontSize", applyUiFontSize, this);
                bg.settings.off("change:articleFontSize", applyArticleFontSize, this);
                bg.sources.off("clear-events", this.handleClearEvents, this);
            }
        },
        handleLayoutChange: function () {
            if (bg.settings.get("layout") === "vertical") {
                this.layoutToVertical();
                this.articles.enableResizing(
                    bg.settings.get("layout"),
                    bg.settings.get("posC")
                );
            } else {
                this.layoutToHorizontal();
                this.articles.enableResizing(
                    bg.settings.get("layout"),
                    bg.settings.get("posB")
                );
            }
        },
        layoutToVertical: function () {
            document.querySelector("#second-pane").classList.add("vertical");
        },
        layoutToHorizontal: function () {
            document.querySelector("#second-pane").classList.remove("vertical");
        },

        handleMouseDown: function (event) {
            if (!event.target.matches(".context-menu, .context-menu *")) {
                this.hideContextMenus();
            }
        },
        hideContextMenus: function () {
            comm.trigger("hide-overlays", { blur: true });
        },
        start: function () {
            const isLoaded = () => {
                if (bg.loaded) {
                    this.attach("feeds", new FeedsLayout());
                    this.attach("articles", new ArticlesLayout());
                    this.attach("content", new ContentLayout());

                    this.feeds.enableResizing(
                        "horizontal",
                        bg.settings.get("posA")
                    );
                    this.articles.enableResizing(
                        "horizontal",
                        bg.settings.get("posB")
                    );
                    applyStylesToSandbox();
                    changeUserStyle();
                    changeInvertColors();
                    this.handleLayoutChange();
                    document.querySelector("body").classList.remove("loading");
                } else {
                    setTimeout(isLoaded, 150);
                }
            };
            isLoaded();
        },
        handleKeyDown: (event) => {
            const activeElement = document.activeElement;
            const hotkeys = bg.settings.get("hotkeys");

            if (
                activeElement &&
                (activeElement.tagName === "INPUT" ||
                    activeElement.tagName === "TEXTAREA")
            ) {
                return;
            }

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

            const activeRegion = activeElement.closest(".region");
            const activeRegionName = activeRegion ? activeRegion.id : null;

            if (activeRegionName && activeRegionName in hotkeys) {
                if (shortcut in hotkeys[activeRegionName]) {
                    app.actions.execute(
                        hotkeys[activeRegionName][shortcut],
                        event
                    );
                    event.preventDefault();
                    return false;
                }
            }

            if (shortcut in hotkeys.global) {
                app.actions.execute(hotkeys.global[shortcut], event);
                event.preventDefault();
                return false;
            }
        },
    }))());
    /**
     * Release this page's subscriptions when the tab goes away.
     * Restarting the whole extension here (the old behaviour) killed running
     * download workers and left other open reader tabs with a dead `window.bg`.
     */
    window.addEventListener("pagehide", () => {
        bg.detachPage(document);
    });

    document.addEventListener("keydown", app.handleKeyDown);

    return app;
});
