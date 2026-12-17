/**
 * @module BgProcess
 * @submodule modules/feedFloor
 */

/**
 * Oldest publication date a feed is still allowed to deliver, so an update
 * does not re-create entries the user already removed.
 *
 * Only live articles are taken into account: counting trash or tombstones kept
 * the floor ancient for anyone with a big trash, and every update re-created
 * the entries they had deleted. Articles without a real publication date carry
 * Date.now() and would only raise the floor, so they are skipped. When the
 * source has no live articles at all the newest date ever seen for it is used,
 * so its whole archive is not ingested again.
 *
 * @method computeFloor
 * @param liveItems {Array} Live articles of one source (have `get`)
 * @param lastArticle {Number} Newest date ever stored for the source
 * @return {Number} Timestamp, 0 when nothing is known yet
 */
define([], function () {
    return function computeFloor(liveItems, lastArticle) {
        const dates = [];

        (liveItems || []).forEach((item) => {
            if (item.get("emptyDate")) {
                return;
            }
            const date = item.get("date");
            if (date) {
                dates.push(date);
            }
        });

        if (dates.length) {
            return Math.min(...dates);
        }
        return lastArticle || 0;
    };
});
