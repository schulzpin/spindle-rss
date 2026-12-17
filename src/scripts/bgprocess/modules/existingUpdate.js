/**
 * @module BgProcess
 * @submodule modules/existingUpdate
 */

/**
 * Builds the merge payload for an article that already exists in the store and
 * whose content changed.
 *
 * The payload keeps the id and source id of the stored row. A feed may hand us
 * a different id for the same article over time (Atom `<id>` vs `<link>`, see
 * RSSParser.getGuid/getOldGuid) and then the pair only matches by `oldId`;
 * queueing the parsed id instead created a second model without a source,
 * which cleanOrphanedItems removed right after it had been drawn.
 *
 * Articles in the trash are not updated at all: nobody reads them, feeds that
 * change on every poll (view counts, "streamed 2 days ago") would keep writing
 * there, and re-marking them unread inflated the trash counters.
 *
 * @method buildExistingUpdate
 * @param incoming {Object} Parsed article
 * @param existing {Item} Stored article matched by id or oldId
 * @return {Object|null} Attributes for items.add(..., {merge: true}), null when
 *                       the stored row is in the trash
 */
define([], function () {
    return function buildExistingUpdate(incoming, existing) {
        if (existing.get("trashed")) {
            return null;
        }

        return {
            id: existing.id,
            sourceID: existing.get("sourceID"),
            content: incoming.content,
            title: incoming.title,
            date: incoming.date,
            author: incoming.author,
            enclosure: incoming.enclosure,
            parsedContent: {},
            unread: true,
            visited: false,
        };
    };
});
