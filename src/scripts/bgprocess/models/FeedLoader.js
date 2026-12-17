/**
 * @module BgProcess
 * @submodule models/FeedLoader
 */
define(["modules/RSSParser", "favicon", "modules/IdCollision", "modules/feedFloor", "modules/existingUpdate"], function (RSSParser, Favicon, IdCollision, computeFloor, buildExistingUpdate) {
    return class FeedLoader {
        constructor(loader) {
            this.loader = loader;
            this.request = new XMLHttpRequest();
            this.request.timeout = 1000 * 15; // TODO: make configurable
            // onFeedProcessed has its own try/catch, but the item loop in
            // onLoad did not: one bad entry escaped the XHR handler and the
            // worker kept the source forever (loading stuck, no downloadNext).
            this.request.onload = () => {
                try {
                    return this.onLoad();
                } catch (error) {
                    console.log("onLoad failed", error);
                    const status = this.request ? this.request.status : 0;
                    // A throw after the items were already added/saved (a 2xx
                    // body that partly processed) is not a fetch failure:
                    // booking lastStatus 0 / errorCount+1 there kept the feed
                    // flagged broken and dropped lastChecked/hasNew.
                    if (status >= 200 && status < 300) {
                        return this.onFeedProcessed({
                            success: true,
                            data: { lastStatus: status },
                        });
                    }
                    return this.downloadFailed(
                        this.model ? this.model.get("url") : null,
                        error
                    );
                }
            };
            this.request.onerror = this.onError.bind(this);
            this.request.ontimeout = this.onTimeout.bind(this);
            this.request.onabort = this.onAbort.bind(this);
        }

        onAbort() {
            this.model.save({ isLoading: false });
        }

        parseProxyResponse() {
            const response = JSON.parse(this.request.responseText);
            return response.items.map((item) => {
                const canonical = item.canonical
                    ? item.canonical[0]
                    : item.alternate[0];
                return {
                    id: item.originId,
                    title: item.title,
                    url: RSSParser.stripUnsafeUrl(canonical.href),
                    date: item.updated
                        ? item.updated
                        : item.published
                        ? item.published
                        : Date.now(),
                    author: item.author ? item.author : "",
                    content: item.content
                        ? item.content.content
                        : item.summary.content,
                    sourceID: this.model.get("id"),
                    dateCreated: Date.now(),
                };
            });
        }

        parseResponse() {
            const response = this.request.responseText;
            const parser = new RSSParser(response, this.model);
            return parser.parse();
        }

        onLoad() {
            // 304 says "the copy you already have is current". There is no body
            // to parse, but nothing failed either: treating it as a failure would
            // bump errorCount, show the broken badge and stretch the poll
            // interval for a healthy feed. Returns before anything touches the
            // source url or lastArticle.
            if (this.request.status === 304) {
                return this.onFeedProcessed({
                    success: true,
                    data: { lastStatus: 304 },
                });
            }

            let parsedData = [];
            const queries = settings.get("queries");
            let modelUrl = this.model.get("url");
            const proxy = this.model.get("proxyThroughFeedly");
            const modelId = this.model.get("id");
            let lastArticle = this.model.get("lastArticle");

            try {
                parsedData = proxy
                    ? this.parseProxyResponse()
                    : this.parseResponse();
            } catch (e) {
                console.log(`Couldn't parse`, modelUrl, e);
                // Without the status this path left the previous value in place,
                // so a 4xx page with an HTML error body kept looking like a 200.
                return this.onFeedProcessed({
                    success: false,
                    data: {
                        lastStatus: this.request ? this.request.status : 0,
                    },
                });
            }

            let foundNewArticles = false;
            let createdNo = 0;
            // Only live articles decide how far back a feed is allowed to reach.
            // Counting trashed/deleted ones kept the floor ancient for anyone
            // with a big trash, so every update re-created entries they had
            // already deleted.
            const currentItems = items.where({
                sourceID: modelId,
                trashed: false,
                deleted: false,
                // A pinned article is kept on purpose, often an old one; letting
                // it lower the floor made the next refresh re-import everything
                // newer than that pinned row as unread.
                pinned: false,
            });
            const knownDates = currentItems;
            // 0 = nothing stored yet. Falls back to the newest date ever seen
            // for this source, so a source whose articles are all in the trash
            // does not re-ingest its whole archive on the next update.
            const earliestDate = computeFloor(knownDates, this.model.get("lastArticle"));

            RegExp.escape = function (text) {
                return String(text).replace(/[-[\]/{}()*+?.\\^$|]/g, "\\$&");
            };
            const insert = [];
            // One stored article can be matched by several entries of the same
            // feed; the last one in the document wins, so two differently
            // written duplicates cannot flip the row on every poll.
            const updates = new Map();

            parsedData.forEach((item) => {
                // One malformed entry (e.g. no title -> item.title.normalize)
                // used to abort the whole loop and, with the 2xx catch, silently
                // drop the rest of the feed on every poll.
                try {
                const existingItem =
                    items.get(item.id) || items.get(item.oldId);

                if (existingItem && IdCollision.isIdCollision(existingItem, modelId)) {
                    IdCollision.report(existingItem, item, modelId);
                    return;
                }

                if (existingItem) {
                    if (existingItem.get("deleted")) {
                        return;
                    }
                    const areDifferent = function (newItem, existingItem) {
                        const existingContent = existingItem.get("content");
                        const newContent = newItem.content;
                        if (existingContent !== newContent) {
                            const existingContentFragment = document
                                .createRange()
                                .createContextualFragment(existingContent);
                            if (!existingContentFragment) {
                                return true;
                            }
                            const newContentFragment = document
                                .createRange()
                                .createContextualFragment(newContent);
                            if (!newContentFragment) {
                                return true;
                            }
                            let existingContentText = "";
                            [...existingContentFragment.children].forEach(
                                (child) => {
                                    existingContentText += child.innerText;
                                }
                            );

                            let newContentText = "";
                            [...newContentFragment.children].forEach(
                                (child) => {
                                    newContentText += child.innerText;
                                }
                            );

                            if (!existingContentText) {
                                return true;
                            }
                            if (
                                existingContentText.trim() !==
                                newContentText.trim()
                            ) {
                                return true;
                            }
                        }
                        return (
                            existingItem.get("title").trim() !==
                            newItem.title.trim()
                        );
                    };

                    if (areDifferent(item, existingItem)) {
                        const payload = buildExistingUpdate(item, existingItem);
                        if (payload) {
                            updates.set(payload.id, payload);
                        }
                    }
                    return;
                }
                if (earliestDate > item.date) {
                    console.log(
                        "discarding entry with date older than the earliest know article in the feed",
                        modelUrl
                    );
                    return;
                }
                foundNewArticles = true;
                item.pinned = queries.some((query) => {
                    query = query.trim();
                    if (!query) {
                        return false;
                    }
                    let searchInContent = false;
                    if (query[0] && query[0] === ":") {
                        query = query.replace(/^:/, "", query);
                        searchInContent = true;
                    }
                    if (!query) {
                        return false;
                    }
                    const expression = new RegExp(RegExp.escape(query), "i");

                    const cleanedTitle = item.title
                        .normalize("NFD")
                        .replace(/[\u0300-\u036f]/g, "");
                    const cleanedAuthor = item.author
                        .normalize("NFD")
                        .replace(/[\u0300-\u036f]/g, "");
                    const cleanedContent = searchInContent
                        ? item.content
                              .normalize("NFD")
                              .replace(/[\u0300-\u036f]/g, "")
                        : "";
                    return (
                        expression.test(cleanedTitle) ||
                        expression.test(cleanedAuthor) ||
                        (searchInContent && expression.test(cleanedContent))
                    );
                });

                insert.push(item);
                lastArticle = Math.max(lastArticle, item.date);
                createdNo++;
                } catch (error) {
                    console.log(
                        "Spindle: skipping broken feed entry",
                        this.model ? this.model.get("url") : null,
                        error
                    );
                }
            });
            items.add([...updates.values()].concat(insert), { sort: false, merge: true });

            // Explicitly save each new item to ensure persistence
            if (insert.length > 0) {
                insert.forEach((item) => {
                    const model = items.get(item.id);
                    if (model) {
                        model.save();
                    }
                });
            }

            // Merged updates live in memory only until saved: without this the
            // new content/unread flags are lost on reload and the same diff is
            // detected again on the next poll.
            if (updates.size > 0) {
                updates.forEach((payload) => {
                    const model = items.get(payload.id);
                    if (model) {
                        model.save();
                    }
                });
            }

            items.sort({
                silent: true,
            });
            if (foundNewArticles) {
                items.trigger("search");
                loader.itemsDownloaded = true;
                // remove old deleted content
                // A stored row may know the article under a different id than the
                // one the feed sends now (Atom <id> vs <link>); a tombstone kept
                // under the old id must still count as "seen in this feed".
                const fetchedIDs = parsedData
                    .reduce((ids, item) => ids.concat([item.id, item.oldId]), [])
                    .filter(Boolean);
                if (fetchedIDs.length > 0) {
                    items
                        .where({
                            sourceID: modelId,
                            deleted: true,
                        })
                        .forEach((item) => {
                            if (item.emptyDate) {
                                return;
                            }
                            if (fetchedIDs.includes(item.id)) {
                                return;
                            }
                            item.destroy();
                        });
                }
            }

            const articlesCount = items.where({
                sourceID: modelId,
                trashed: false,
            }).length;

            const unreadArticlesCount = items.where({
                sourceID: this.model.get("id"),
                unread: true,
                trashed: false,
            }).length;

            if (this.request.responseURL !== modelUrl) {
                modelUrl = this.request.responseURL;
            }

            const modelUpdate = {
                count: unreadArticlesCount,
                countAll: articlesCount,
                lastUpdate: Date.now(),
                hasNew: foundNewArticles || this.model.get("hasNew"),
                // Was hardcoded to 200, so a 4xx body that still parsed as XML
                // looked like a healthy fetch and reset errorCount.
                lastStatus: this.request ? this.request.status : 0,
                lastArticle: lastArticle,
                url: modelUrl,
            };

            info.set({
                allCountUnvisited: info.get("allCountUnvisited") + createdNo,
            });

            function isFaviconExpired(model) {
                return (
                    model.get("faviconExpires") <
                    Math.round(new Date().getTime() / 1000)
                );
            }

            if (isFaviconExpired(this.model)) {
                return Favicon.getFavicon(this.model)
                    .then(
                        (response) => {
                            modelUpdate.favicon = response.favicon;
                            modelUpdate.faviconExpires =
                                response.faviconExpires;
                        },
                        (err) => {
                            modelUpdate.faviconExpires =
                                Math.round(new Date().getTime() / 1000) +
                                60 * 60 * 24 * 7;
                            console.warn(
                                `Couldn't load favicon for:`,
                                modelUrl,
                                err
                            );
                        }
                    )
                    .finally(() => {
                        return this.onFeedProcessed({ data: modelUpdate });
                    });
            }

            return this.onFeedProcessed({ data: modelUpdate });
        }

        onTimeout() {
            return this.onFeedProcessed({ success: false });
        }

        onError() {
            this.model.save({
                lastStatus: this.request.status,
            });
            return this.onFeedProcessed({
                success: false,
                isOnline: this.request.status > 0,
            });
        }

        getAutoRemoveTime(model) {
            return parseInt(model.get("autoremove")) === -1
                ? parseInt(settings.get("autoremove"))
                : parseInt(model.get("autoremove"));
        }

        getAutoRemoveSetting(model) {
            return getElementSetting(model, "autoremovesetting");
        }

        removeOldItems() {
            const autoRemove = this.getAutoRemoveTime(this.model);
            if (!autoRemove) {
                return;
            }
            const itemsFilter = {
                sourceID: this.model.get("id"),
                deleted: false,
                // Already trashed items must not get a fresh trashedOn on every
                // download, or the trash timer would never expire them.
                trashed: false,
                pinned: false,
            };

            const autoRemoveSetting = this.getAutoRemoveSetting(this.model);
            if (autoRemoveSetting === "KEEP_UNVISITED") {
                itemsFilter["visited"] = true;
            }

            if (autoRemoveSetting === "KEEP_UNREAD") {
                itemsFilter["unread"] = false;
                itemsFilter["visited"] = true;
            }

            const now = Date.now();
            items.where(itemsFilter).forEach((item) => {
                const date = item.get("dateCreated") || item.get("date");
                const removalDelayInMs =
                    this.getAutoRemoveTime(this.model) * 24 * 60 * 60 * 1000;
                if (now - date > removalDelayInMs) {
                    // Trash first: the user can still change their mind, and the
                    // trash timer (autoremovetrash) does the irreversible part.
                    item.trash();
                }
            });
        }

        onFeedProcessed(result = {}) {
            try {
                return this.onFeedProcessedSafely(result);
            } catch (error) {
                // A throw here used to die inside the XHR callback: the worker
                // never called sourceLoaded/downloadNext and the loader stayed
                // busy forever with that source stuck in sourcesLoading.
                return this.downloadFailed(
                    this.model ? this.model.get("url") : null,
                    error
                );
            }
        }

        onFeedProcessedSafely(result = {}) {
            // A body that parses is not proof of a healthy fetch: an error page
            // can still be valid XML. Success now also requires an HTTP 2xx.
            const requestStatus = this.request ? this.request.status : 0;
            // 304 is a successful revalidation: the cached copy is current.
            const httpOk =
                requestStatus === 0 ||
                requestStatus === 304 ||
                (requestStatus >= 200 && requestStatus < 300);
            const success = "success" in result ? result.success : httpOk;
            const isOnline =
                `isOnline` in result
                    ? result.isOnline &&
                      (typeof navigator.onLine !== "undefined"
                          ? navigator.onLine
                          : true)
                    : true;
            // removeOldItems() trashes rows and moves source.count through Info.
            // modelUpdate.count/countAll were computed in onLoad AFTER the new
            // rows were added, so they are right; only the delta from the
            // trashed rows has to be applied on top of them (overwriting with
            // this.model.get() dropped the freshly added articles).
            const countBefore = this.model.get("count");
            const countAllBefore = this.model.get("countAll");
            if (success && isOnline) {
                this.removeOldItems(this.model);
            }
            const data = `data` in result ? result.data : {};
            if ("count" in data || "countAll" in data) {
                data.count =
                    data.count + (this.model.get("count") - countBefore);
                data.countAll =
                    data.countAll + (this.model.get("countAll") - countAllBefore);
            }
            Object.assign(data, {
                isLoading: false,
                lastChecked: Date.now(),
                errorCount: success
                    ? 0
                    : isOnline
                    ? this.model.get("errorCount") + 1
                    : this.model.get("errorCount"),
                folderID:
                    this.model.get("folderID") === ""
                        ? "0"
                        : this.model.get("folderID"),
            });

            this.model.save(data);
            this.model.trigger("update", { ok: success || !isOnline });
            this.loader.sourceLoaded(this.model);
            this.downloadNext();
        }

        downloadNext() {
            try {
                return this.downloadNextSource();
            } catch (error) {
                // A broken/relative URL, a missing navigator.locks, a non-Latin1
                // credential in btoa(): any sync throw here used to abandon the
                // worker with `sourcesLoading` still holding the source, so the
                // spinner stayed on and nothing else downloaded until restart.
                return this.downloadFailed(
                    this.model ? this.model.get("url") : null,
                    error
                );
            }
        }

        /**
         * Books a failed attempt: mark the source, free the worker slot, move on.
         */
        downloadFailed(url, error) {
            const model = this.model;
            console.error("Spindle: download failed for " + url, error);
            if (!model) {
                // Nothing to book - but the worker still has to be released,
                // otherwise `loading` never goes back to false.
                return this.loader.workerFinished(this);
            }
            if (model.get("isLoading")) {
                model.set("isLoading", false);
            }
            try {
                model.save({
                    lastStatus: 0,
                    errorCount: model.get("errorCount") + 1,
                });
            } catch (saveError) {
                // The original failure may have been this very save; the worker
                // still has to be released, so a second failure must not escape.
                console.error("Spindle: could not record the failure", saveError);
            }
            // Release the slot only if this source is still booked to us:
            // a throw arriving after the normal path would otherwise count twice.
            if (this.loader.sourcesLoading.indexOf(model) !== -1) {
                this.loader.sourceLoaded(model);
            }
            // Always schedule the next download: a sync throw BEFORE the slot
            // was booked (new URL() in downloadNextSource, a lock rejection)
            // would otherwise leave loading=true with the queue stopped.
            // Deferred on purpose: a list of broken sources would otherwise
            // recurse downloadNext() -> downloadFailed() -> downloadNext()
            // synchronously once per source and overflow the stack.
            return setTimeout(() => {
                this.downloadNext();
            }, 0);
        }

        downloadNextSource() {
            this.model = this.loader.sourcesToLoad.shift();
            if (!this.model) {
                return this.loader.workerFinished(this);
            }
            if (loader.sourcesLoading.includes(this.model)) {
                // may happen if source is still loading after last attempt
                return this.downloadNext();
            }

            let sourceUrl = this.model.get("url");
            const origin = new URL(sourceUrl).origin;
            // Firefox < 96 has no Web Locks API and the manifest sets no
            // strict_min_version, so fall back instead of failing every feed.
            const lock =
                navigator.locks && navigator.locks.request
                    ? navigator.locks.request(origin, () => {
                          if (
                              Date.now() <
                                  (this.loader.timestamps[origin] || 0) +
                                      1000 * 1 &&
                              origin.includes("openrss.org")
                          ) {
                              return false;
                          }
                          this.loader.timestamps[origin] = Date.now();
                          return true;
                      })
                    : Promise.resolve(true);
            lock
                .then((canContinue) => {
                    if (!canContinue) {
                        this.loader.sourcesToLoad.push(this.model);
                        return this.downloadNext();
                    }

                    this.loader.sourcesLoading.push(this.model);
                    if (settings.get("showSpinner")) {
                        this.model.set("isLoading", true);
                    }
                    const shouldUseFeedlyCache =
                        this.model.get("proxyThroughFeedly");
                    if (shouldUseFeedlyCache) {
                        const itemsArray = items.where({
                            sourceID: this.model.get("id"),
                        });
                        let date = 0;
                        itemsArray.forEach((item) => {
                            const itemDate = item.get("date");
                            if (itemDate > date) {
                                date = itemDate;
                            }
                        });
                        sourceUrl =
                            "https://cloud.feedly.com/v3/streams/contents?streamId=feed%2F" +
                            encodeURIComponent(sourceUrl) +
                            "&count=" +
                            1000 +
                            ("&newerThan=" + date);
                    }
                    this.request.open("GET", sourceUrl);
                    if (sourceUrl.startsWith("https://openrss.org/")) {
                        this.request.setRequestHeader(
                            "User-Agent",
                            navigator.userAgent + " + SmartRSS"
                        );
                    }
                    if (
                        !shouldUseFeedlyCache &&
                        (this.model.get("username") ||
                            this.model.get("password"))
                    ) {
                        const username = this.model.get("username") || "";
                        const password = this.model.getPass() || "";
                        this.request.withCredentials = true;
                        this.request.setRequestHeader(
                            "Authorization",
                            "Basic " + btoa(`${username}:${password}`)
                        );
                    }
                    this.request.send();
                })
                .catch((error) => {
                    // Async failures inside the lock callback (btoa on non-Latin1
                    // credentials, setRequestHeader, send) rejected silently and
                    // stalled the worker exactly like a sync throw would.
                    this.downloadFailed(sourceUrl, error);
                });
        }
    };
});
