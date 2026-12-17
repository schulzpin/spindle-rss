require.config({
    baseUrl: "scripts/app",
    waitSeconds: 0,

    paths: {
        jquery: "../libs/jquery.min",
        underscore: "../libs/underscore.min",
        backbone: "../libs/backbone.min",
        text: "../libs/require.text",
    },

    shim: {
        jquery: {
            exports: "$",
        },
        backbone: {
            deps: ["underscore"],
            exports: "Backbone",
        },
        underscore: {
            exports: "_",
        },
    },
});

/**
 * The reader is useless without its background page, and until now a failure
 * here left the tab in `body.loading` forever with no word to the user.
 */
function showStartupError(reason) {
    console.error("Spindle: could not start the reader", reason);
    const host = document.body || document.documentElement;
    if (!host) {
        return;
    }
    host.classList.remove("loading");
    // Only one notice: the watchdog and a late rejection can both get here.
    let notice = document.querySelector(".startup-error");
    if (!notice) {
        notice = document.createElement("p");
        notice.className = "startup-error";
        host.appendChild(notice);
    }
    notice.textContent =
        "Spindle could not start (" +
        reason +
        "). Reload the extension from about:debugging and open the reader again.";
}

/**
 * A late success must not leave the failure notice above a working reader.
 */
function clearStartupError() {
    const notice = document.querySelector(".startup-error");
    if (notice) {
        notice.remove();
    }
}

// Cold start: the reader tab can load while bg.js has not even created
// `appStarted`, and `getBackgroundPage` answers undefined until the persistent
// background exists. Both waits live in helpers/backgroundReady so the reader
// and the options page cannot drift apart.
requirejs(["helpers/backgroundReady"], function (backgroundReady) {
    backgroundReady.withBackgroundPage(function (bg) {
        /**
         * Setup work, that has to be done before any dependencies get executed
         */
        if (!bg) {
            showStartupError("the background page is not reachable");
            return;
        }
        window.bg = bg;
        /**
         * Unique id of this reader page. The background uses it to tell subscriptions
         * of different tabs apart, and to drop ours when the page goes away.
         */
        window.tabID = crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now()) + "-" + Math.random();

        // The old code had no error path and no timeout: a background that never
        // finishes starting left the reader blank, and a missing AMD module left it
        // blank too, because requirejs was called without an errback.
        const watchdog = setTimeout(() => {
            showStartupError("the background did not finish starting");
        }, 15000);

        backgroundReady
            .waitForBackground(bg, 15000)
            .then(
                () =>
                    new Promise((resolve, reject) => {
                        requirejs(["app"], resolve, reject);
                    })
            )
            .then((app) => {
                clearTimeout(watchdog);
                app.start();
                clearStartupError();
            })
            .catch((error) => {
                clearTimeout(watchdog);
                showStartupError(error && error.message ? error.message : error);
            });
    });
}, function () {
    showStartupError("could not load the startup module");
});
