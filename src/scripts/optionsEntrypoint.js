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
 * Same cold-start race as the reader: the options page can be opened before the
 * persistent background exists, and `bg.appStarted` is then simply undefined.
 */
requirejs(
    ["helpers/backgroundReady"],
    function (backgroundReady) {
        backgroundReady.withBackgroundPage(function (bg) {
            if (!bg) {
                document.body.textContent = "Spindle: the background page is not reachable. Reload the extension from about:debugging and open the settings again.";
                return;
            }
            window.bg = bg;
            backgroundReady
                .waitForBackground(bg, 15000)
                .then(function () {
                    requirejs(["options"], function () {});
                })
                .catch(function (error) {
                    document.body.textContent = "Spindle could not start (" + (error && error.message ? error.message : error) + "). Reload the extension from about:debugging and open the settings again.";
                });
        });
    },
    function () {
        document.body.textContent = "Spindle: could not load the settings module. Reload the extension from about:debugging.";
    }
);
