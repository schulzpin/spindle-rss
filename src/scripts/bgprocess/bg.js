/**
 * @module BgProcess
 */

define(function (require) {
    const Animation = require("modules/Animation");
    const Settings = require("models/Settings");
    const Info = require("models/Info");
    const Source = require("models/Source");
    const Sources = require("collections/Sources");
    const Item = require("models/Item");
    const Items = require("collections/Items");
    const Folders = require("collections/Folders");
    const Loader = require("models/Loader");
    const Folder = require("models/Folder");
    const Toolbars = require("collections/Toolbars");

    /**
     * Messages
     */
    function addSource(address) {
        address = address.replace(/^feed:/i, "https:");

        const duplicate = sources.findWhere({ url: address });

        if (duplicate) {
            duplicate.trigger("change");
            openRSS(false, duplicate.get("id"));
            return;
        }
        const source = sources.create(
            {
                title: address,
                url: address,
            },
            { wait: true }
        );
        openRSS(false, source.get("id"));
    }

    function createLinksMenu() {
        if (!getBoolean("displaySubscribeToLink")) {
            return;
        }
        browser.contextMenus.create({
            title: "Subscribe to this feed",
            contexts: ["link"],
            checked: false,
            onclick: (info) => {
                addSource(info.linkUrl);
            },
        });
    }

    function onMessage(message) {
        if (!Object.prototype.hasOwnProperty.call(message, "action")) {
            return;
        }

        if (message.action === "load-all") {
            loader.downloadAll(true);
            return;
        }

        if (message.action === "new-rss" && message.value) {
            addSource(message.value);
            return;
        }
        if (message.action === "list-feeds") {
            browser.contextMenus.removeAll();
            createLinksMenu();
            if (!settings.get("detectFeeds")) {
                return;
            }
            setTimeout(() => {
                let feeds = message.value;
                let subscribedFound = 0;
                let unsubscribedFound = 0;
                if (settings.get("hideSubscribedFeeds") === "hide") {
                    feeds = feeds.filter((feed) => {
                        // Counters were swapped here: a feed already subscribed
                        // was counted as subscribedFound only when it was NOT
                        // found, which mis-drove showNewArticlesIcon.
                        const subscribed = sources.where({ url: feed.url }).length > 0;
                        if (subscribed) {
                            subscribedFound++;
                        } else {
                            unsubscribedFound++;
                        }
                        return !subscribed;
                    });
                } else {
                    feeds = feeds.map((feed) => {
                        const isFound = sources.where({ url: feed.url }).length;
                        if (isFound) {
                            subscribedFound++;
                            feed.title = "[*] " + feed.title;
                        } else {
                            unsubscribedFound++;
                        }
                        return feed;
                    });
                }

                if (feeds.length === 0) {
                    Animation.handleIconChange();
                    return;
                }

                const whenToChangeIcon = settings.get("showNewArticlesIcon");
                let shouldChangeIcon = true;
                if (
                    whenToChangeIcon === "not-subscribed-found" &&
                    unsubscribedFound === 0
                ) {
                    shouldChangeIcon = false;
                }
                if (
                    whenToChangeIcon === "no-subscribed-found" &&
                    subscribedFound > 0
                ) {
                    shouldChangeIcon = false;
                }
                if (whenToChangeIcon === "never") {
                    shouldChangeIcon = false;
                }
                if (shouldChangeIcon) {
                    browser.browserAction.setIcon({
                        path:
                            "/images/icon19-" +
                            settings.get("sourcesFoundIcon") +
                            ".png",
                    });
                }
                browser.contextMenus.create(
                    {
                        id: "SmartRss",
                        contexts: ["browser_action"],
                        title: "Subscribe",
                    },
                    function () {
                        feeds.forEach(function (feed) {
                            browser.contextMenus.create({
                                id: feed.url,
                                title: feed.title,
                                contexts: ["browser_action"],
                                parentId: "SmartRss",
                                onclick: function () {
                                    addSource(feed.url);
                                },
                            });
                        });
                    }
                );
                if (settings.get("badgeMode") === "sources") {
                    browser.browserAction.setBadgeText({
                        text: feeds.length.toString(),
                    });
                }
            }, 250);
        }
        if (message.action === "visibility-lost") {
            Animation.handleIconChange();
            browser.contextMenus.removeAll();
            createLinksMenu();
            if (settings.get("badgeMode") === "sources") {
                browser.browserAction.setBadgeText({ text: "" });
            }
        }
        if (message.action === "get-setting") {
            return new Promise((resolve) => {
                resolve(settings.get(message.key));
            });
        }
        if (message.action === "save-setting") {
            return new Promise((resolve) => {
                settings.save(message.key, message.value);
                resolve(settings.get(message.key));
            });
        }

        if (message.action === "get-settings") {
            return new Promise((resolve) => {
                resolve(settings.attributes);
            });
        }
    }

    browser.runtime.onMessage.addListener(onMessage);

    function openRSS(closeIfActive, focusSource) {
        const url = browser.runtime.getURL("rss.html");
        browser.tabs.query({ url: url }, (tabs) => {
            if (tabs[0]) {
                if (tabs[0].active && closeIfActive) {
                    browser.tabs.remove(tabs[0].id);
                    return;
                }
                browser.tabs.update(tabs[0].id, {
                    active: true,
                });
                if (focusSource) {
                    window.sourceToFocus = focusSource;
                }
                return;
            }
            window.sourceToFocus = focusSource;
            if (settings.get("openInNewTab")) {
                browser.tabs.create(
                    {
                        url: url,
                    },
                    () => {}
                );
            } else {
                browser.tabs.update({ url: url });
            }
        });
    }

    function openInNewTab() {
        browser.tabs.create(
            {
                url: browser.runtime.getURL("rss.html"),
            },
            () => {}
        );
    }

    browser.browserAction.onClicked.addListener(function (tab, onClickData) {
        if (typeof onClickData !== "undefined") {
            if (onClickData.button === 1) {
                openInNewTab();
                return;
            }
        }
        openRSS(true);
    });

    window.openRSS = openRSS;

    /**
     * Update animations
     */
    Animation.start();

    /**
     * Items
     */
    window.Source = Source;
    window.Item = Item;
    window.Folder = Folder;

    /**
     * DB models
     */
    window.settings = new Settings();
    window.info = new Info();
    window.sources = new Sources();
    window.items = new Items();
    window.folders = new Folders();
    window.loaded = false;

    /**
     * This is used for when new feed is subscribed and smart rss tab is opened to focus the newly added feed
     */
    window.sourceToFocus = null;

    window.toolbars = new Toolbars();

    window.loader = new Loader();

    window.valueToBoolean = function (value) {
        if (
            value === 1 ||
            value === "1" ||
            value === "on" ||
            value === "yes" ||
            value === "true" ||
            value === true
        ) {
            return true;
        }
        if (
            value === 0 ||
            value === "0" ||
            value === "off" ||
            value === "no" ||
            value === "false" ||
            value === false
        ) {
            return false;
        }
        return value;
    };

    window.getBoolean = function (name) {
        return valueToBoolean(settings.get(name));
    };

    window.getElementBoolean = function (element, setting) {
        const elementValue = element.get(setting);
        if (elementValue === "global") {
            return getBoolean(setting);
        }
        return valueToBoolean(elementValue);
    };

    window.getElementSetting = function (element, setting) {
        const elementSetting = element.get(setting);
        return elementSetting === "global" || elementSetting === "USE_GLOBAL"
            ? settings.get(setting)
            : elementSetting;
    };

    function fetchOne(tasks, failures = []) {
        return new Promise((resolve) => {
            if (tasks.length === 0) {
                resolve(failures);
                return;
            }
            const oneTask = tasks.shift();
            oneTask
                .then(() => resolve(fetchOne(tasks, failures)))
                .catch((error) => {
                    failures.push(error);
                    resolve(fetchOne(tasks, failures));
                });
        });
    }

    function fetchAll() {
        const tasks = [];
        tasks.push(settings.fetch({ silent: true }));
        tasks.push(folders.fetch({ silent: true }));
        tasks.push(sources.fetch({ silent: true }));
        tasks.push(toolbars.fetch({ silent: true }));
        tasks.push(items.fetch({ silent: true }));

        return fetchOne(tasks);
    }

    window.fetchAll = fetchAll;
    window.fetchOne = fetchOne;
    window.reloadExt = function () {
        browser.runtime.reload();
    };

    window.__detach = { log: [], removed: 0, errors: 0, lastError: null };

    /**
     * Drops the subscriptions a reader page left on the background objects.
     *
     * Subscriptions are cheap but never freed by themselves: the collections,
     * their models and the counters model all live in the background page, so a
     * closed tab keeps its handlers (and the views behind them) alive. Restarting
     * the whole extension on tab close - the old workaround - also killed running
     * downloads and made other open tabs lose their background.
     *
     * A handler registered with a view as its context, where that view's element
     * belongs to the closing document, is ours to remove. Handlers registered
     * without a context cannot be attributed and are left alone.
     *
     * @param doc {Document} document of the page that is going away
     * @returns {Number} number of subscriptions removed
     */
    window.detachPage = function (doc) {
        const collections = [settings, folders, sources, toolbars, items];
        // Views subscribe on single models too (SourceView, ItemView, FolderView)
        // and on the counters model (SpecialView). Those handlers live on the
        // model rather than the collection and leak exactly the same way.
        const subjects = collections.slice();
        collections.forEach((collection) => {
            if (collection.models) {
                collection.models.forEach((model) => subjects.push(model));
            }
        });
        subjects.push(info);

        let removed = 0;
        let errors = 0;

        window.__detach.log.push({
            when: Date.now(),
            hasDoc: !!doc,
            started: true,
            subjects: subjects.length,
        });
        // Keep the journal bounded: it lives as long as the background page.
        if (window.__detach.log.length > 20) {
            window.__detach.log.splice(0, window.__detach.log.length - 20);
        }

        subjects.forEach((subject) => {
            const events = subject._events || {};
            Object.keys(events).forEach((eventName) => {
                const handlers = events[eventName];
                if (!Array.isArray(handlers)) {
                    return; // 'all' and other special buckets are not per-view
                }
                handlers.slice().forEach((handler) => {
                    const context = handler.context;
                    if (!context) {
                        return; // no view = we cannot tell which page it belongs to
                    }
                    let belongsToPage = false;
                    try {
                        const element = context.el;
                        if (element) {
                            const owner = element.ownerDocument;
                            // Same document = this page. A null owner means the
                            // element was already detached, so its page is gone.
                            belongsToPage = owner === doc || owner === null;
                        }
                    } catch (error) {
                        // "can't access dead object": the page is already gone.
                        belongsToPage = true;
                    }
                    if (belongsToPage) {
                        try {
                            subject.off(eventName, handler.callback, context);
                            removed++;
                        } catch (error) {
                            // Backbone cannot compare a dead context: drop the
                            // entry straight out of the bucket instead.
                            const list = subject._events
                                ? subject._events[eventName]
                                : null;
                            const index = Array.isArray(list)
                                ? list.indexOf(handler)
                                : -1;
                            if (index !== -1) {
                                list.splice(index, 1);
                                removed++;
                            } else {
                                errors++;
                                window.__detach.lastError = String(error);
                            }
                        }
                    }
                });
            });
        });

        window.__detach.removed = removed;
        window.__detach.errors = errors;
        window.__detach.log.push({
            when: Date.now(),
            removed,
            errors,
        });
        return removed;
    };

    window.appStarted = new Promise((resolve) => {
        /**
         * Init
         */

        fetchAll().then(function (failedCollections) {
            window.collectionsIncomplete = failedCollections.length > 0;
            if (window.collectionsIncomplete) {
                console.error(
                    "Spindle: failed to load " +
                        failedCollections.length +
                        " collection(s) from IndexedDB. Destructive cleanup is " +
                        "disabled until the extension is reloaded."
                );
            }
            window.items.sort();
            /**
             * Load counters for specials
             */
            info.refreshSpecialCounters();

            /**
             * Set events
             */

            sources.on("add", function (source) {
                loader.download(source);
            });

            sources.on("change:url", function (source) {
                loader.download(source);
            });

            sources.on("change:title", function (source) {
                if (!source.get("title")) {
                    loader.download(source);
                }
                sources.sort();
            });

            sources.on("change:hasNew", Animation.handleIconChange);
            settings.on("change:icon", Animation.handleIconChange);

            info.setEvents(sources);

            /**
             * Init
             */

            const version = settings.get("version") || 0;
            if (version < 1) {
                items.forEach((item) => {
                    item.save("id", item.get("id") + item.get("sourceID"));
                });
                settings.save("version", 1);
            }

            if (version < 2) {
                // Until now the shipped defaults were "never", so an install
                // holding those values never chose unlimited growth. Move it to
                // the 60/30 retention; both knobs stay editable in the options.
                if (!settings.get("autoremove")) {
                    settings.save("autoremove", 60);
                }
                if (!settings.get("autoremovetrash")) {
                    settings.save("autoremovetrash", 30);
                }
                settings.save("version", 2);
            }

            if (version < 3) {
                // "Invert colors" was a CSS filter over the whole document;
                // themes replaced it, and an inverted interface meant a dark one.
                if (settings.get("invertColors")) {
                    settings.save("theme", "coal");
                }
                settings.save("version", 3);
            }

            if (version < 4) {
                // The day/night switch needs to remember one palette per mode:
                // whatever the user runs today becomes their pick for that mode.
                const currentTheme = settings.get("theme") || "frost";
                const darkThemes = ["coal", "midnight", "dusk"];
                if (darkThemes.includes(currentTheme)) {
                    settings.save("themeDark", currentTheme);
                } else {
                    settings.save("themeLight", currentTheme);
                }
                settings.save("version", 4);
            }

            browser.alarms.create("scheduler", {
                periodInMinutes: 1,
            });

            // The trash is measured in days: sweeping it every minute was pure
            // wake-ups. Once at startup and every 12 hours is plenty, and the
            // startup pass is what retires a backlog right after an update.
            const cleanTrash = () => {
                const trashCleaningDelay = settings.get("autoremovetrash");
                if (!trashCleaningDelay) {
                    return;
                }
                const now = Date.now();
                const trashCleaningDelayInMs =
                    trashCleaningDelay * 1000 * 60 * 60 * 24;
                items
                    .where({ trashed: true, deleted: false })
                    .forEach((item) => {
                        if (
                            now - item.get("trashedOn") >
                            trashCleaningDelayInMs
                        ) {
                            item.markAsDeleted();
                        }
                    });
            };

            browser.alarms.create("trash-cleanup", {
                periodInMinutes: 12 * 60,
            });

            browser.alarms.onAlarm.addListener((alarm) => {
                if (alarm.name === "scheduler") {
                    if (!settings.get("disableAutoUpdate")) {
                        loader.downloadAll();
                    }
                } else if (alarm.name === "trash-cleanup") {
                    cleanTrash();
                }
            });

            cleanTrash();

            /**
             * onclick:button -> open RSS
             */
            createLinksMenu();

            /**
             * Set icon
             */
            Animation.stop();
            window.loaded = true;
            resolve(true);
        });
    });
});
