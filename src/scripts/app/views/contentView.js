/**
 * @module App
 * @submodule views/contentView
 */
define(function (require) {
    const BB = require("backbone");
    const dateUtils = require("helpers/dateUtils");
    const safeHtml = require("helpers/safeHtml");
    const Locale = require("modules/Locale");

    /**
     * Full view of one article (right column)
     * @class ContentView
     * @constructor
     * @extends Backbone.View
     */
    let ContentView = BB.View.extend({
        /**
         * Tag name of content view element
         * @property tagName
         * @default 'header'
         * @type String
         */
        tagName: "header",
        events: {
            mousedown: "handleMouseDown",
            "click .pin-button": "handlePinClick",
            keydown: "handleKeyDown",
        },

        view: "",

        /**
         * Changes pin state
         * @method handlePinClick
         * @triggered on click on pin button
         * @param event {MouseEvent}
         */
        handlePinClick: function (event) {
            const target = event.target;
            if (target.classList.contains("pinned")) {
                target.classList.remove("pinned");
            } else {
                target.classList.add("pinned");
            }
            this.model.save({
                pinned: target.classList.contains("pinned"),
            });
        },

        /**
         * Called when new instance is created
         * @method initialize
         */
        initialize: function () {
            this.on("attach", this.handleAttached);

            bg.items.on("change:pinned", this.handleItemsPin, this);
            bg.sources.on("clear-events", this.handleClearEvents, this);
        },

        /**
         * Sets comm event listeners
         * @method handleAttached
         * @triggered when content view is attached to DOM
         */
        handleAttached: function () {
            app.on(
                "select:article-list",
                function (data) {
                    this.handleNewSelected(
                        bg.items.findWhere({ id: data.value })
                    );
                },
                this
            );

            app.on(
                "space-pressed",
                function () {
                    this.handleSpace();
                },
                this
            );

            app.on(
                "no-items:article-list",
                function () {
                    if (this.renderTimeout) {
                        clearTimeout(this.renderTimeout);
                    }
                    this.model = null;
                    this.hide();
                },
                this
            );
        },

        /**
         * Next page in article or next unread article
         * @method handleSpace
         * @triggered when space is pressed in middle column
         */
        handleSpace: function () {
            const cw = document.querySelector("#content");
            if (cw.offsetHeight + cw.scrollTop >= cw.scrollHeight) {
                app.trigger("give-me-next");
            } else {
                cw.scrollBy(0, cw.offsetHeight * 0.85);
            }
        },

        /**
         * Unbinds all listeners to bg process
         * @method handleClearEvents
         * @triggered when tab is closed/refreshed
         * @param id {Number} id of the closed tab
         */
        handleClearEvents: function (id) {
            if (!window || id === tabID) {
                bg.items.off("change:pinned", this.handleItemsPin, this);
                bg.sources.off("clear-events", this.handleClearEvents, this);
            }
        },

        /**
         * Sets the pin button state
         * @method handleItemsPin
         * @triggered when the pin state of the article is changed
         * @param model {Item} article that had its pin state changed
         */
        handleItemsPin: function (model) {
            if (model === this.model) {
                const pinButton = this.el.querySelector(".pin-button");
                if (this.model.get("pinned")) {
                    pinButton.classList.add("pinned");
                } else {
                    pinButton.classList.remove("pinned");
                }
            }
        },

        /**
         * Gets formatted date (according to settings) from given unix time
         * @method getFormattedDate
         * @param unixtime {Number}
         */
        getFormattedDate: function (unixtime) {
            const dateFormats = {
                normal: "DD.MM.YYYY",
                iso: "YYYY-MM-DD",
                us: "MM/DD/YYYY",
            };
            const pickedFormat =
                dateFormats[bg.settings.get("dateType") || "normal"] ||
                dateFormats["normal"];

            const timeFormat =
                bg.settings.get("hoursFormat") === "12h"
                    ? "H:mm:ss a"
                    : "hh:mm:ss";

            return dateUtils.formatDate(
                unixtime,
                pickedFormat + " " + timeFormat
            );
        },

        /**
         * Rendering of article is delayed with timeout for 50ms to speed up quick select changes in article list.
         * This property contains descriptor for that timeout.
         * @property renderTimeout
         * @default null
         * @type Number
         */
        renderTimeout: null,

        /**
         * Renders articles content asynchronously
         * @method render
         * @chainable
         */
        render: function (overrideView = "") {
            clearTimeout(this.renderTimeout);

            this.renderTimeout = setTimeout(async () => {
                if (!this.model) {
                    return;
                }
                const modelUrl = this.model.get("url");

                this.show();
                const source = this.model.getSource();
                const openEnclosure = bg.getElementBoolean(
                    source,
                    "openEnclosure"
                );
                const defaultView = bg.getElementSetting(source, "defaultView");

                const data = Object.create(this.model.attributes);
                data.date = this.getFormattedDate(this.model.get("date"));
                data.titleIsLink = bg.getBoolean("titleIsLink");
                data.open = openEnclosure;

                let content = "";
                let contentFailed = false;

                if (overrideView !== "") {
                    this.view = overrideView;
                } else {
                    this.view = defaultView;
                }

                if (this.view === "feed") {
                    content = this.model.get("content");
                } else if (this.view === "mozilla") {
                    // Fetching the original page can fail in a dozen ways
                    // (offline, 403, a paywall, Readability giving up). Every
                    // one of them used to escape as an unhandled rejection and
                    // leave a blank pane with no explanation.
                    try {
                        const response = await fetch(this.model.get("url"), {
                            method: "GET",
                            redirect: "follow", // manual, *follow, error
                            referrerPolicy: "no-referrer",
                        });
                        if (!response.ok && response.status !== 0) {
                            // Status 0 is a non-HTTP document (file://): it is
                            // not an error, and FeedLoader treats it the same way.
                            throw new Error("HTTP " + response.status);
                        }
                        const websiteContent = await response.text();

                        const parser = new DOMParser();
                        const websiteDocument = parser.parseFromString(
                            websiteContent,
                            "text/html"
                        );
                        const Readability = require("../../libs/readability");
                        if (this.model.get("url") !== modelUrl) {
                            return;
                        }
                        const parsed = new Readability(websiteDocument).parse();
                        content = (parsed && parsed.content) || "";
                    } catch (error) {
                        console.error(
                            "Spindle: could not load the full article",
                            error
                        );
                        content = "";
                    }
                    if (!content) {
                        contentFailed = true;
                    }
                }
                const toRemove = browser.runtime.getURL("");
                const re = new RegExp(toRemove, "g");
                content = content.replace(re, "/");

                while (this.el.firstChild) {
                    this.el.removeChild(this.el.firstChild);
                }

                const fragment = document
                    .createRange()
                    .createContextualFragment(
                        require("text!templates/contentView.html")
                    );
                fragment.querySelector(".author").textContent = data.author;
                fragment.querySelector(".date").textContent = data.date;
                if (data.pinned) {
                    fragment
                        .querySelector(".pin-button")
                        .classList.add("pinned");
                }

                function createEnclosure(enclosureData) {
                    let newEnclosure;

                    switch (enclosureData.medium) {
                        case "image": {
                            newEnclosure = document
                                .createRange()
                                .createContextualFragment(
                                    require("text!templates/enclosureImage.html")
                                );
                            const img = newEnclosure.querySelector("img");
                            img.src = safeHtml.safeUrl(enclosureData.url);
                            img.alt = enclosureData.name;
                            break;
                        }
                        case "video": {
                            newEnclosure = document
                                .createRange()
                                .createContextualFragment(
                                    require("text!templates/enclosureVideo.html")
                                );
                            const video = newEnclosure.querySelector("video");
                            video.querySelector("source").src =
                                safeHtml.safeUrl(enclosureData.url);
                            video.querySelector("source").type =
                                enclosureData.type;
                            break;
                        }
                        case "audio": {
                            newEnclosure = document
                                .createRange()
                                .createContextualFragment(
                                    require("text!templates/enclosureAudio.html")
                                );
                            const audio = newEnclosure.querySelector("audio");
                            audio.querySelector("source").src =
                                safeHtml.safeUrl(enclosureData.url);
                            break;
                        }
                        case "youtube": {
                            newEnclosure = document
                                .createRange()
                                .createContextualFragment(
                                    require("text!templates/enclosureYoutubeCover.html")
                                );
                            // The old greedy regex took "watch" out of
                            // watch?v=ID, and threw on URLs without a query at
                            // all (whole article render aborted).
                            const videoId = (() => {
                                let parsed = null;
                                try {
                                    parsed = new URL(enclosureData.url);
                                } catch (error) {
                                    return null;
                                }
                                const fromQuery = parsed.searchParams.get("v");
                                if (fromQuery) {
                                    return fromQuery;
                                }
                                const fromPath = /\/(?:embed|v|shorts)\/([^/?#]+)/.exec(parsed.pathname);
                                return fromPath ? fromPath[1] : null;
                            })();
                            if (!videoId) {
                                // Unknown YouTube shape (/live/ID, videoseries):
                                // fall back to the general link enclosure instead
                                // of an inert cover with no poster and no click.
                                newEnclosure = document
                                    .createRange()
                                    .createContextualFragment(
                                        require("text!templates/enclosureGeneral.html")
                                    );
                                break;
                            }

                            // A YouTube embed cannot play inside the reader: the
                            // extension origin sends no HTTP Referer, so YouTube
                            // answers Error 153 (embedder.identity.missing.referrer).
                            // The old inline player lived right here in the header
                            // (not in the sandboxed article frame). The cover is
                            // therefore a thumbnail linking to the watch page.
                            const posterUrl = `https://i.ytimg.com/vi/${encodeURIComponent(
                                videoId
                            )}/hqdefault.jpg`;
                            const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
                                videoId
                            )}`;
                            const cover =
                                newEnclosure.querySelector(".youtube-cover");
                            cover.href = safeHtml.safeUrl(watchUrl);
                            cover.style.backgroundImage = `url("${posterUrl}")`;
                            cover.setAttribute(
                                "aria-label",
                                Locale.translate("WATCH_ON_YOUTUBE")
                            );

                            break;
                        }
                        default: {
                            newEnclosure = document
                                .createRange()
                                .createContextualFragment(
                                    require("text!templates/enclosureGeneral.html")
                                );
                        }
                    }

                    // The cover template has two anchors: prefer the summary
                    // one explicitly so the order of the markup cannot make
                    // this overwrite the cover link (and wipe its span).
                    const link =
                        newEnclosure.querySelector("summary a") ||
                        newEnclosure.querySelector("a");
                    link.href = safeHtml.safeUrl(enclosureData.url);
                    link.textContent = enclosureData.name;

                    return newEnclosure;
                }

                if (data.enclosure) {
                    const enclosures = Array.isArray(data.enclosure)
                        ? data.enclosure
                        : [data.enclosure];
                    enclosures.forEach((enclosureData) => {
                        const enclosure = createEnclosure(enclosureData);
                        fragment
                            .querySelector("#below-h1")
                            .appendChild(enclosure);
                    });
                    if (data.open && enclosures.length === 1) {
                        fragment
                            .querySelector(".enclosure")
                            .setAttribute("open", "open");
                    }
                }
                this.el.appendChild(fragment);
                const h1 = this.el.querySelector("h1");
                if (data.titleIsLink) {
                    const link = document.createElement("a");
                    link.target = "_blank";
                    link.tabindex = "-1";
                    link.href = safeHtml.safeUrl(data.url) || "#";
                    link.textContent = data.title;
                    h1.appendChild(link);
                } else {
                    h1.textContent = data.title;
                }

                // first load might be too soon
                const sandbox = app.content.sandbox;
                const frame = sandbox.el;

                frame.setAttribute("scrolling", "no");

                const resizeFrame = () => {
                    const scrollHeight =
                        frame.contentDocument.body.scrollHeight;
                    frame.style.minHeight = "10px";
                    frame.style.minHeight = "70%";
                    frame.style.minHeight = `${scrollHeight}px`;

                    frame.style.height = "10px";
                    frame.style.height = "70%";
                    frame.style.height = `${scrollHeight}px`;
                };

                const loadContent = () => {
                    const articleUrl = this.model.get("url");
                    // Older/imported rows can carry url '' or false; new URL()
                    // threw there and the body never rendered.
                    let articleDomain = "about:blank";
                    try {
                        articleDomain = new URL(articleUrl).origin;
                    } catch (error) {
                        articleDomain = "about:blank";
                    }

                    let base = frame.contentDocument.querySelector("base");
                    base.href = articleDomain;

                    frame.contentWindow.scrollTo(0, 0);
                    document.querySelector("#content").scrollTo(0, 0);
                    this.applyArticleFontSize();

                    const contentElement =
                        frame.contentDocument.querySelector(
                            "#smart-rss-content"
                        );

                    while (contentElement.firstChild) {
                        contentElement.removeChild(contentElement.firstChild);
                    }

                    let fragment;
                    // Feed markup is untrusted: strip scripts, handlers, frames,
                    // forms and unsafe URLs before it becomes live DOM.
                    const safeContent = safeHtml.sanitizeHtml(content);
                    // Plain-text feeds have no block tags of their own: keep their
                    // newlines, while HTML feeds must not turn every line of the
                    // source markup into a blank line (that doubled paragraph gaps).
                    const hasBlocks = /<(p|div|br|li|ul|ol|h[1-6]|blockquote|table|figure)\b/i.test(safeContent);
                    contentElement.classList.toggle("plain-text", !hasBlocks);
                    switch (data.enclosure ? data.enclosure.medium : null) {
                        case "youtube":
                            fragment = document
                                .createRange()
                                .createContextualFragment(
                                    safeContent.replace(/\r/g, "<br>")
                                );
                            break;
                        default:
                            fragment = document
                                .createRange()
                                .createContextualFragment(safeContent);
                    }
                    contentElement.appendChild(fragment);
                    if (contentFailed) {
                        const notice = frame.contentDocument.createElement("p");
                        notice.className = "content-error";
                        notice.textContent = Locale.translate(
                            "FULL_ARTICLE_FAILED"
                        );
                        contentElement.appendChild(notice);
                    }

                    frame.contentDocument.querySelector("#smart-rss-url").href =
                        safeHtml.safeUrl(articleUrl);
                    // The footer shows the link only: printing the raw URL under it
                    // duplicated the same address as unclickable text.
                    frame.contentDocument
                        .querySelectorAll("#full-article-url, #smart-rss-url-text")
                        .forEach((el) => el.remove());

                    const clickHandler = (event) => {
                        if (event.target.matches("a")) {
                            event.stopPropagation();
                            const href = event.target.getAttribute("href");
                            if (!href || href[0] !== "#") {
                                return true;
                            }
                            event.preventDefault();
                            const name = href.substring(1);
                            const nameElement =
                                frame.contentDocument.querySelector(
                                    '[name="' + name + ']"'
                                );
                            const idElement =
                                frame.contentDocument.getElementById(name);
                            let element = null;
                            if (nameElement) {
                                element = nameElement;
                            } else if (idElement) {
                                element = idElement;
                            }
                            if (element) {
                                const getOffset = function (el) {
                                    const box = el.getBoundingClientRect();

                                    return {
                                        top:
                                            box.top +
                                            frame.contentWindow.pageYOffset -
                                            frame.contentDocument
                                                .documentElement.clientTop,
                                        left:
                                            box.left +
                                            frame.contentWindow.pageXOffset -
                                            frame.contentDocument
                                                .documentElement.clientLeft,
                                    };
                                };

                                const offset = getOffset(element);
                                frame.contentWindow.scrollTo(
                                    offset.left,
                                    offset.top
                                );
                            }

                            return false;
                        }
                    };

                    if (this._docClickHandler) {
                        frame.contentDocument.removeEventListener(
                            "click",
                            this._docClickHandler
                        );
                    }
                    this._docClickHandler = clickHandler;
                    frame.contentDocument.addEventListener(
                        "click",
                        this._docClickHandler
                    );

                    if (this._docLoadHandler) {
                        frame.contentDocument.removeEventListener(
                            "load",
                            this._docLoadHandler
                        );
                    }
                    this._docLoadHandler = resizeFrame;
                    frame.contentDocument.addEventListener("load", this._docLoadHandler);

                    if (typeof ResizeObserver !== "undefined") {
                        // One observer per render leaked: each article view kept
                        // observing the OLD document's body forever.
                        if (this._resizeObserver) {
                            this._resizeObserver.disconnect();
                        }
                        this._resizeObserver = new ResizeObserver(resizeFrame);
                        this._resizeObserver.observe(frame.contentDocument.body);
                    }

                    [
                        ...frame.contentDocument.querySelectorAll(
                            "img, picture, iframe, video, audio"
                        ),
                    ].forEach((element) => {
                        // No more watch->embed rewrite: YouTube iframes were
                        // stripped by the sanitizer anyway, and an embed cannot
                        // play inside the sandboxed frame (see the cover link).
                        element.onload = resizeFrame;
                    });
                    resizeFrame();
                };

                if (sandbox.loaded) {
                    loadContent();
                } else {
                    sandbox.on("load", loadContent);
                }
            }, 50);

            return this;
        },

        /**
         * The article lives in its own document: a percentage there resolves
         * against the frame's default 16px, so the reader's UI scale never
         * reached it. Compute from the already-scaled root instead:
         * article size = UI size x Article font size.
         */
        applyArticleFontSize: function () {
            const frame = document.querySelector('[name="sandbox"]');
            const doc = frame && frame.contentDocument;
            if (!doc || !doc.documentElement) {
                return;
            }
            const uiRoot = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            const scale = (parseFloat(bg.settings.get("articleFontSize")) || 100) / 100;
            doc.documentElement.style.fontSize = uiRoot * scale + "px";
        },

        /**
         * Replaces old article model with newly selected one
         * @method handleNewSelected
         * @param model {Item} The new article model
         */
        handleNewSelected: function (model) {
            if (model === this.model) {
                return;
            }
            this.model = model;
            if (!this.model) {
                // should not happen but happens
                this.hide();
            } else {
                this.render();
            }
        },

        /**
         * Hides contents (header, iframe)
         * @method hide
         */
        hide: function () {
            [...document.querySelectorAll("header,iframe")].forEach(
                (element) => {
                    element.hidden = true;
                }
            );
        },

        /**
         * Show contents (header, iframe)
         * @method hide
         */
        show: function () {
            [...document.querySelectorAll("header,iframe")].forEach(
                (element) => {
                    element.hidden = false;
                }
            );
        },
    });

    return new ContentView();
});
