const request = indexedDB.open("backbone-indexeddb", 4);

let db;
let content;
let pendingAction = null;
// Set when the SMART import aborts: pending IDB requests then fail with
// AbortError and must not be counted as settled writes (otherwise "finished"
// would follow "error" and the page would report a successful import).
let importAborted = false;

request.addEventListener("error", function () {
    postMessage({
        action: "error",
        value:
            "Cannot open the database: " +
            (this.error ? this.error.name : "unknown error"),
    });
});

request.addEventListener("success", function () {
    db = this.result;
    runPending();
});

/**
 * Runs the import that was requested, whichever arrived first: the message or
 * the database opening. The success handler used to call startImport() no
 * matter what was asked, so a settings import could silently run the SMART
 * path instead - and finish with an empty result.
 */
function runPending() {
    if (!db || !pendingAction) {
        return;
    }
    const action = pendingAction;
    pendingAction = null;
    resetImportCounters();
    if (action === "settings") {
        startSettingsImport();
    } else {
        startImport();
    }
}

onmessage = function (e) {
    if (e.data.action === "file-content") {
        content = e.data.value;
        pendingAction = "import";
        runPending();
    }
    if (e.data.action === "settings") {
        content = e.data.value;
        pendingAction = "settings";
        runPending();
    }
};

let writes = 0;
let skipped = 0;
let reportedFailure = false;

function resetImportCounters() {
    writes = 0;
    skipped = 0;
    reportedFailure = false;
}

/**
 * Books one write request of an import.
 *
 * @param req {IDBRequest} request returned by add()
 * @param options {Object}
 * @param options.finishedAction {String} message posted when the last write settles
 * @param options.abortOnError {Boolean} true = a rejected write cancels the whole
 *        transaction (atomic import, used for settings). false = skip that record
 *        and keep the rest (bulk import of a .smart backup: a duplicate id in an
 *        old file must not throw the whole archive away).
 */
function handleReq(req, options = {}) {
    const finishedAction = options.finishedAction || "finished";
    const abortOnError = !!options.abortOnError;

    const settle = () => {
        if (importAborted) {
            return;
        }
        writes--;
        if (writes <= 0) {
            postMessage({ action: finishedAction });
        }
    };

    writes++;
    req.onsuccess = settle;
    req.onerror = function (event) {
        // After transaction.abort() every pending request also errors
        // (AbortError); settling here would post "finished" after "error" and
        // the options page would show a successful import over an abort.
        if (importAborted) {
            return;
        }
        const name =
            event.target && event.target.error
                ? event.target.error.name
                : "write error";

        if (abortOnError) {
            writes--;
            // No preventDefault(): the default action aborts the transaction,
            // which is what an atomic import needs once clear() has run.
            if (!reportedFailure) {
                reportedFailure = true;
                postMessage({
                    action: "error",
                    value:
                        "Import failed (" + name + "). Nothing was changed.",
                });
            }
            return;
        }

        // Bulk import: swallow this one failure and let the transaction finish.
        event.preventDefault();
        skipped++;
        postMessage({
            action: "message",
            value: "Skipped " + skipped + " record(s): " + name,
        });
        settle();
    };
}

function startSettingsImport() {
    const transaction = db.transaction(["settings-backbone"], "readwrite");
    const settings = transaction.objectStore("settings-backbone");

    // Export writes one settings record (an object); older builds may write an
    // array. Normalise both — otherwise `.length` is undefined, the insert loop
    // never runs, and clear() below wipes every setting without restoring any.
    const rawSettings = content.settings;
    const importedSettings = Array.isArray(rawSettings)
        ? rawSettings
        : rawSettings && typeof rawSettings === "object"
        ? [rawSettings]
        : [];

    if (importedSettings.length > 0) {
        settings.clear();
        for (let i = 0, j = importedSettings.length; i < j; i++) {
            const record = Object.assign({}, importedSettings[i]);
            if (!record.id) {
                record.id = "settings-id";
            }
            try {
                handleReq(settings.add(record), {
                    finishedAction: "finished-settings",
                    abortOnError: true,
                });
            } catch (error) {
                // clear() already ran inside this transaction: abort it,
                // otherwise the wipe commits without the replacement records.
                transaction.abort();
                postMessage({
                    action: "error",
                    value:
                        "Settings file could not be imported: " +
                        error.message +
                        ". Nothing was changed.",
                });
                return;
            }
            if (i % 10 === 0) {
                postMessage({
                    action: "message-settings",
                    value: "Settings: " + i + "/" + j,
                });
            }
        }
    }
    if (writes === 0) {
        postMessage({ action: "finished-settings" });
    } else {
        postMessage({ action: "message-settings", value: "Writing..." });
    }
}

function startImport() {
    const transaction = db.transaction(
        ["folders-backbone", "sources-backbone", "items-backbone"],
        "readwrite"
    );
    const folders = transaction.objectStore("folders-backbone");
    const sources = transaction.objectStore("sources-backbone");
    const items = transaction.objectStore("items-backbone");

    const importedFolders = content.folders;
    const importedSources = content.sources;
    const importedItems = content.items;
    importAborted = false;

    // An ASYNC abort (quota exceeded, clear() request error) never reaches the
    // sync catch: the pending requests just fail with AbortError and would be
    // settled as bulk skips, posting "finished" over an unchanged database.
    transaction.onabort = () => {
        if (importAborted) {
            return; // our own abort from the catch below already reported
        }
        importAborted = true;
        postMessage({
            action: "error",
            value:
                "Spindle import was rolled back: " +
                (transaction.error ? transaction.error.name : "abort") +
                ". Nothing was changed.",
        });
    };

    try {
        if (Array.isArray(importedFolders)) {
            folders.clear();
            for (let i = 0, j = importedFolders.length; i < j; i++) {
                handleReq(folders.add(importedFolders[i]));
                if (i % 10 === 0) {
                    postMessage({
                        action: "message",
                        value: "Folders: " + i + "/" + j,
                    });
                }
            }
        }

        if (Array.isArray(importedSources)) {
            sources.clear();
            for (let i = 0, j = importedSources.length; i < j; i++) {
                handleReq(sources.add(importedSources[i]));
                if (i % 10 === 0) {
                    postMessage({
                        action: "message",
                        value: "Feeds: " + i + "/" + j,
                    });
                }
            }
        }

        if (Array.isArray(importedItems)) {
            items.clear();
            for (let i = 0, j = importedItems.length; i < j; i++) {
                handleReq(items.add(importedItems[i]));
                if (i % 10 === 0) {
                    postMessage({
                        action: "message",
                        value: "Articles: " + i + "/" + j,
                    });
                }
            }
        }
    } catch (error) {
        // clear() already ran inside this transaction: abort it, otherwise the
        // wipe commits without the replacement records.
        importAborted = true;
        transaction.abort();
        postMessage({
            action: "error",
            value:
                "Spindle file could not be imported: " +
                error.message +
                ". Nothing was changed.",
        });
        return;
    }

    if (writes === 0) {
        postMessage({ action: "finished" });
    } else {
        postMessage({ action: "message", value: "Writing..." });
    }
}
