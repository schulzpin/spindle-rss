/**
 * @module App
 * @submodule helpers/backgroundReady
 */
define([], function () {
    /**
     * A tab restored at browser start asks for the background page before the
     * persistent background exists, and `getBackgroundPage` answers `undefined`
     * once with no way back. Poll instead of giving up on the first miss.
     * @method withBackgroundPage
     * @param callback {Function} receives the background page, or null on timeout
     * @param timeoutMs {Number}
     */
    function withBackgroundPage(callback, timeoutMs) {
        const deadline = Date.now() + (timeoutMs || 10000);
        (function poll() {
            browser.runtime.getBackgroundPage(function (bg) {
                if (bg) {
                    callback(bg);
                    return;
                }
                if (Date.now() > deadline) {
                    callback(null);
                    return;
                }
                setTimeout(poll, 250);
            });
        })();
    }

    /**
     * Wait until the background has finished its own init.
     * The timer is installed once for the whole wait: `bg.appStarted` is a
     * thenable, and a background whose init never resolves would otherwise hang
     * here with no timeout at all.
     * @method waitForBackground
     * @param bg {Window} background page
     * @param timeoutMs {Number}
     * @return {Promise}
     */
    function waitForBackground(bg, timeoutMs) {
        return new Promise(function (resolve, reject) {
            let settled = false;
            const timer = setTimeout(function () {
                if (!settled) {
                    settled = true;
                    reject(new Error("the background did not finish starting"));
                }
            }, timeoutMs);
            const done = function () {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve();
                }
            };
            const fail = function (error) {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    reject(error);
                }
            };
            (function poll() {
                if (bg.appStarted && typeof bg.appStarted.then === "function") {
                    bg.appStarted.then(done, fail);
                    return;
                }
                if (bg.loaded) {
                    done();
                    return;
                }
                setTimeout(poll, 50);
            })();
        });
    }

    return {
        withBackgroundPage: withBackgroundPage,
        waitForBackground: waitForBackground,
    };
});
