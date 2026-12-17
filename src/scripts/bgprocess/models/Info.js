/**
 * @module BgProcess
 * @submodule models/Info
 */
define(["backbone", "modules/Animation"], function (BB, animation) {
    let handleAllCountChange = function (model) {
        if (settings.get("badgeMode") === "disabled") {
            if (model === settings) {
                browser.browserAction.setBadgeText({ text: "" });
            }
            return;
        }

        if (model === settings) {
            if (settings.get("badgeMode") === "sources") {
                // "sources" is driven by list-feeds; clear the old number now
                // instead of leaving the unread/unvisited badge until then.
                browser.browserAction.setBadgeText({ text: "" });
                return;
            }
            if (settings.get("badgeMode") === "unread") {
                info.off("change:allCountUnvisited", handleAllCountChange);
                info.on("change:allCountUnread", handleAllCountChange);
            } else {
                info.off("change:allCountUnread", handleAllCountChange);
                info.on("change:allCountUnvisited", handleAllCountChange);
            }
        }
        if (info.badgeTimeout) {
            return;
        }

        info.badgeTimeout = setTimeout(function () {
            // badgeMode "sources" is driven by the found-feeds counter in
            // bg.js (list-feeds); writing allCountUnread here overwrote it
            // on every article change.
            if (settings.get("badgeMode") === "sources") {
                info.badgeTimeout = null;
                return;
            }
            let val;
            if (settings.get("badgeMode") === "unread") {
                val =
                    info.get("allCountUnread") > 99
                        ? "+"
                        : info.get("allCountUnread");
            } else {
                val =
                    info.get("allCountUnvisited") > 99
                        ? "+"
                        : info.get("allCountUnvisited");
            }

            val = val <= 0 ? "" : String(val);
            browser.browserAction.setBadgeText({ text: val });
            browser.browserAction.setBadgeBackgroundColor({ color: "#777" });
            info.badgeTimeout = null;
        });
    };

    /**
     * This model stores info about count of read/unread/unvisited/total of all feeds and in trash
     * @class Info
     * @constructor
     * @extends Backbone.Model
     */
    let Info = BB.Model.extend({
        defaults: {
            id: "info-id",
            allCountUnread: 0,
            allCountTotal: 0,
            allCountUnvisited: 0,
            trashCountUnread: 0,
            trashCountTotal: 0,
            pinnedCountUnread: 0,
            pinnedCountTotal: 0,
        },
        badgeTimeout: null,
        refreshSpecialCounters: function () {
            // Sources first: change:count/change:countAll listeners adjust
            // info by (new - previous), so writing the totals before the
            // sources would subtract the same delta twice.
            sources.forEach(function (source) {
                source.set({
                    count: items.where({
                        trashed: false,
                        sourceID: source.id,
                        unread: true,
                    }).length,
                    countAll: items.where({
                        trashed: false,
                        sourceID: source.id,
                    }).length,
                });
            });

            this.set({
                allCountUnread: items.where({
                    trashed: false,
                    deleted: false,
                    unread: true,
                }).length,
                allCountTotal: items.where({ trashed: false, deleted: false })
                    .length,
                allCountUnvisited: items.where({
                    visited: false,
                    trashed: false,
                }).length,
                trashCountUnread: items.where({
                    trashed: true,
                    deleted: false,
                    unread: true,
                }).length,
                trashCountTotal: items.where({ trashed: true, deleted: false })
                    .length,
                pinnedCountUnread: items.where({
                    trashed: false,
                    deleted: false,
                    unread: true,
                    pinned: true,
                }).length,
                pinnedCountTotal: items.where({
                    trashed: false,
                    deleted: false,
                    pinned: true,
                }).length,
            });

            folders.forEach(function (folder) {
                let count = 0;
                let countAll = 0;
                sources
                    .where({ folderID: folder.id })
                    .forEach(function (source) {
                        count += source.get("count");
                        countAll += source.get("countAll");
                    });
                folder.set({ count: count, countAll: countAll });
            });
        },
        setEvents: function () {
            settings.on("change:badgeMode", handleAllCountChange);
            if (settings.get("badgeMode") === "unread") {
                info.on("change:allCountUnread", handleAllCountChange);
            } else if (settings.get("badgeMode") === "unvisited") {
                info.on("change:allCountUnvisited", handleAllCountChange);
            }
            handleAllCountChange();

            sources.on("destroy", function (source) {
                let trashUnread = 0;
                let trashAll = 0;
                let allUnvisited = 0;
                let pinnedAll = 0;
                let pinnedUnread = 0;
                items
                    .where({ sourceID: source.get("id") })
                    .forEach(function (item) {
                        if (!item.get("deleted")) {
                            if (!item.get("visited")) {
                                allUnvisited++;
                            }
                            if (item.get("trashed")) {
                                trashAll++;
                            }
                            if (item.get("trashed") && item.get("unread")) {
                                trashUnread++;
                            }
                            if (item.get("pinned") && !item.get("trashed")) {
                                pinnedAll++;
                            }
                            if (
                                item.get("pinned") &&
                                !item.get("trashed") &&
                                item.get("unread")
                            ) {
                                pinnedUnread++;
                            }
                        }
                        item.destroy();
                    });

                info.set({
                    allCountUnread:
                        info.get("allCountUnread") - source.get("count"),
                    allCountTotal:
                        info.get("allCountTotal") - source.get("countAll"),
                    allCountUnvisited:
                        info.get("allCountUnvisited") - allUnvisited,
                    trashCountUnread:
                        info.get("trashCountUnread") - trashUnread,
                    trashCountTotal: info.get("trashCountTotal") - trashAll,
                    pinnedCountUnread:
                        info.get("pinnedCountUnread") - pinnedUnread,
                    pinnedCountTotal: info.get("pinnedCountTotal") - pinnedAll,
                });

                if (source.get("folderID")) {
                    const folder = folders.findWhere({
                        id: source.get("folderID"),
                    });
                    if (folder) {
                        folder.set({
                            count: folder.get("count") - source.get("count"),
                            countAll:
                                folder.get("countAll") - source.get("countAll"),
                        });
                    }
                }

                if (source.get("hasNew")) {
                    animation.handleIconChange();
                }
            });

            items.on("change:unread", function (model) {
                const source = model.getSource();
                if (!model.previous("trashed")) {
                    if (model.get("unread") === true) {
                        source.set({
                            count: source.get("count") + 1,
                        });
                    } else {
                        source.set({
                            count: source.get("count") - 1,
                        });

                        if (
                            source.get("count") === 0 &&
                            source.get("hasNew") === true
                        ) {
                            source.save("hasNew", false);
                        }
                    }

                    // Pinned badge read "N unread in Pinned" never followed
                    // mark-as-read: this handler was the only place that could
                    // keep pinnedCountUnread in sync.
                    if (
                        model.get("pinned") === true &&
                        model.get("deleted") !== true
                    ) {
                        info.set({
                            pinnedCountUnread:
                                info.get("pinnedCountUnread") +
                                (model.get("unread") === true ? 1 : -1),
                        });
                    }
                } else if (!model.get("deleted")) {
                    info.set({
                        trashCountUnread:
                            info.get("trashCountUnread") +
                            (model.get("unread") ? 1 : -1),
                    });
                }
            });

            items.on("change:trashed", function (model) {
                const source = model.getSource();
                if (model.get("unread") === true) {
                    if (model.get("trashed") === true) {
                        source.set({
                            count: source.get("count") - 1,
                            countAll: source.get("countAll") - 1,
                        });

                        if (
                            source.get("count") === 0 &&
                            source.get("hasNew") === true
                        ) {
                            source.save("hasNew", false);
                        }
                    } else {
                        source.set({
                            count: source.get("count") + 1,
                            countAll: source.get("countAll") + 1,
                        });
                    }

                    if (!model.get("deleted")) {
                        info.set({
                            trashCountTotal:
                                info.get("trashCountTotal") +
                                (model.get("trashed") ? 1 : -1),
                            trashCountUnread:
                                info.get("trashCountUnread") +
                                (model.get("trashed") ? 1 : -1),
                        });
                    }
                } else {
                    source.set({
                        countAll:
                            source.get("countAll") +
                            (model.get("trashed") ? -1 : 1),
                    });

                    if (!model.get("deleted")) {
                        info.set({
                            trashCountTotal:
                                info.get("trashCountTotal") +
                                (model.get("trashed") ? 1 : -1),
                        });
                    }
                }

                if (!model.get("deleted")) {
                    info.set({
                        pinnedCountTotal:
                            info.get("pinnedCountTotal") +
                            (model.get("trashed") ? -1 : 1) *
                                (model.get("pinned") ? 1 : 0),
                        // Unread pinned rows only: a trashed read pinned item
                        // used to move the unread counter too.
                        pinnedCountUnread:
                            info.get("pinnedCountUnread") +
                            (model.get("trashed") ? -1 : 1) *
                                (model.get("pinned") ? 1 : 0) *
                                (model.get("unread") === true ? 1 : 0),
                    });
                }
            });

            items.on("change:deleted", function (model) {
                if (model.previous("trashed") === true) {
                    info.set({
                        trashCountTotal: info.get("trashCountTotal") - 1,
                        trashCountUnread: !model.previous("unread")
                            ? info.get("trashCountUnread")
                            : info.get("trashCountUnread") - 1,
                    });
                }
            });

            items.on("change:pinned", function (model) {
                // A row that was ALREADY trashed or deleted is not in the pinned
                // counters any more (change:trashed took it out), so unpinning
                // it there must not subtract again. Judge the previous state:
                // markAsDeleted() on a LIVE pinned row flips trashed, deleted
                // and pinned in one save, and change:trashed skips the pinned
                // block for deleted rows - this handler is its only decrement.
                if (model.previous("trashed") || model.previous("deleted")) {
                    return;
                }
                const change = model.previous("pinned") ? -1 : 1;
                info.set({
                    pinnedCountTotal: info.get("pinnedCountTotal") + change,
                    pinnedCountUnread: !model.previous("unread")
                        ? info.get("pinnedCountUnread")
                        : info.get("pinnedCountUnread") + change,
                });
            });

            items.on("change:visited", function (model) {
                info.set({
                    allCountUnvisited:
                        info.get("allCountUnvisited") +
                        (model.get("visited") ? -1 : 1),
                });
            });

            sources.on("change:count", function (source) {
                // SPECIALS
                info.set({
                    allCountUnread:
                        info.get("allCountUnread") +
                        source.get("count") -
                        source.previous("count"),
                });

                // FOLDER
                if (!source.get("folderID")) {
                    return;
                }

                const folder = folders.findWhere({
                    id: source.get("folderID"),
                });
                if (!folder) {
                    return;
                }

                folder.set({
                    count:
                        folder.get("count") +
                        source.get("count") -
                        source.previous("count"),
                });
            });

            sources.on("change:countAll", function (source) {
                // SPECIALS
                info.set({
                    allCountTotal:
                        info.get("allCountTotal") +
                        source.get("countAll") -
                        source.previous("countAll"),
                });

                // FOLDER
                if (!source.get("folderID")) {
                    return;
                }

                const folder = folders.findWhere({
                    id: source.get("folderID"),
                });
                if (!folder) {
                    return;
                }

                folder.set({
                    countAll:
                        folder.get("countAll") +
                        source.get("countAll") -
                        source.previous("countAll"),
                });
            });

            const isRealFolderId = (value) => value !== undefined && value !== null && value !== "" && value !== 0 && value !== "0";

            sources.on("change:folderID", function (source) {
                let folder;
                if (isRealFolderId(source.get("folderID"))) {
                    folder = folders.findWhere({ id: source.get("folderID") });
                    if (folder) {
                        folder.set({
                            count: folder.get("count") + source.get("count"),
                            countAll:
                                folder.get("countAll") + source.get("countAll"),
                        });
                    }
                }

                if (isRealFolderId(source.previous("folderID"))) {
                    folder = folders.findWhere({
                        id: source.previous("folderID"),
                    });
                    if (folder) {
                        folder.set({
                            count: Math.max(
                                folder.get("count") - source.get("count"),
                                0
                            ),
                            countAll: Math.max(
                                folder.get("countAll") - source.get("countAll"),
                                0
                            ),
                        });
                    }
                }
            });
        },
    });

    return Info;
});
