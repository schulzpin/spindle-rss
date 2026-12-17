/**
 * @module BgProcess
 * @submodule modules/IdCollision
 */
define([], function () {
    // Reported once per pair for the lifetime of the page: a broken feed must
    // not flood the console on every refresh.
    const reportedPairs = new Set();

    /**
     * Two feeds can produce the same article id. RSSParser.getGuid()
     * concatenates the feed guid and the source id with no separator, so
     * "abc12" + "345" and "abc123" + "45" both give "abc12345".
     * Kept as a dependency-free module so the rule is testable on its own.
     * @class IdCollision
     */
    return {
        /**
         * @method isIdCollision
         * @param existingItem {Item} model found by the incoming id, may be null
         * @param sourceId {String|Number} source of the incoming article
         * @return {Boolean}
         */
        isIdCollision: function (existingItem, sourceId) {
            if (!existingItem) {
                return false;
            }
            return String(existingItem.get("sourceID")) !== String(sourceId);
        },

        /**
         * Logs a collision and returns true, so the caller skips the article
         * instead of letting it overwrite another feed's entry.
         * @method report
         * @param existingItem {Item}
         * @param incoming {Object} parsed article
         * @param sourceId {String|Number}
         * @return {Boolean} always true
         */
        report: function (existingItem, incoming, sourceId) {
            const pair = existingItem.get("id") + "|" + sourceId;
            if (reportedPairs.has(pair)) {
                return true;
            }
            reportedPairs.add(pair);
            console.error(
                "Spindle: article id collision - id \"" +
                    existingItem.get("id") +
                    "\" belongs to source " +
                    existingItem.get("sourceID") +
                    ", article from source " +
                    sourceId +
                    " skipped. Titles: \"" +
                    String(existingItem.get("title") || "").slice(0, 60) +
                    "\" / \"" +
                    String((incoming && incoming.title) || "").slice(0, 60) +
                    "\""
            );
            return true;
        },
    };
});
