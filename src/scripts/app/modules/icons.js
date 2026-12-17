/**
 * @module App
 * @submodule modules/icons
 *
 * Vector versions of the toolbar and list icons. Each one is a 16x16 stroke
 * drawing returned as a data URI, meant to be used as `mask-image`: the shape
 * comes from here, the colour from the theme (`background-color`).
 *
 * The upstream PNGs were painted once and never followed a palette: on dark
 * themes a dark envelope on a dark toolbar was almost invisible.
 */
define([], function () {
    function svg(body, options) {
        const opts = options || {};
        const stroke = opts.stroke === false ? 'none' : 'black';
        const fill = opts.fill ? 'black' : 'none';
        const markup =
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' " +
            "fill='" + fill + "' stroke='" + stroke + "' stroke-width='1.4' " +
            "stroke-linecap='round' stroke-linejoin='round'>" + body + "</svg>";
        return "data:image/svg+xml," + encodeURIComponent(markup);
    }

    const ICONS = {
        // settings
        "options.png": svg(
            "<circle cx='8' cy='8' r='2.3'/>" +
            "<path d='M8 1.9v1.7M8 12.4v1.7M1.9 8h1.7M12.4 8h1.7M3.7 3.7l1.2 1.2M11.1 11.1l1.2 1.2M12.3 3.7l-1.2 1.2M4.9 11.1l-1.2 1.2'/>"
        ),
        // refresh
        "reload.png": svg(
            "<path d='M13.2 8a5.2 5.2 0 1 1-1.7-3.9'/>" +
            "<path d='M13.2 2.6v3.1h-3.1'/>"
        ),
        // stop updating
        "stop.png": svg("<rect x='4.2' y='4.2' width='7.6' height='7.6' rx='1.2'/>", { fill: true, stroke: false }),
        // mark as read
        "read.png": svg(
            "<path d='M1.9 4.2h12.2v8.4H1.9z'/>" +
            "<path d='M1.9 4.6L8 9.4l6.1-4.8'/>"
        ),
        // delete / trash
        "delete.png": svg(
            "<path d='M2.9 4.4h10.2'/>" +
            "<path d='M6.3 4.4V2.9h3.4v1.5'/>" +
            "<path d='M4.4 4.4l.7 8.7h5.8l.7-8.7'/>"
        ),
        // back
        "back.png": svg("<path d='M9.6 3.2L4.8 8l4.8 4.8'/><path d='M4.8 8h8.2'/>"),
        // feed properties (pencil)
        "properties.png": svg(
            "<path d='M3 13l.9-2.9 6.4-6.4 2 2L5.9 12.1z'/>" +
            "<path d='M9.6 4.4l2 2'/>"
        ),
        // add feed
        "add.png": svg("<path d='M8 3.2v9.6M3.2 8h9.6'/>"),
        // new folder
        "add_folder.png": svg(
            "<path d='M2 5.4h4.6l1.2 1.5H14v6.5H2z'/>" +
            "<path d='M8 8.7v3.4M6.3 10.4h3.4'/>"
        ),
        // undelete
        "undelete.png": svg(
            "<path d='M3.6 8.4a4.6 4.6 0 1 0 1.5-3.4'/>" +
            "<path d='M3.4 2.6v2.9h2.9'/>"
        ),
        // open the full article
        "full_article.png": svg(
            "<path d='M9.2 2.8h4v4'/>" +
            "<path d='M13.2 2.8L7.4 8.6'/>" +
            "<path d='M11.6 9.4v3.8H2.8V4.4h3.8'/>"
        ),
        // find next / previous
        "find_next.png": svg("<path d='M5.6 3.4L10.2 8l-4.6 4.6'/>"),
        "find_previous.png": svg("<path d='M10.4 3.4L5.8 8l4.6 4.6'/>"),
        // folder states
        "folder.png": svg("<path d='M2 4.9h4.7l1.2 1.5H14v6.7H2z'/>"),
        "folder_opened.png": svg(
            "<path d='M2 13.1l2.1-5.6h11l-2.1 5.6z'/>" +
            "<path d='M2 13.1V4.9h4.4l1.2 1.5h4.9'/>"
        ),
        // mark all as read
        "read_all.png": svg(
            "<path d='M1.9 4.2h10.2v7.6H1.9z'/>" +
            "<path d='M1.9 4.6l5.1 4 5.1-4'/>" +
            "<path d='M10.6 12.4l1.6 1.6 2.4-3'/>"
        ),
        // switch layout
        "report.png": svg(
            "<rect x='2.2' y='3.2' width='11.6' height='9.6' rx='1.2'/>" +
            "<path d='M6.4 3.2v9.6M9.8 3.2v9.6'/>"
        ),
        // show only unread: a page with text lines (was the 📰 emoji)
        "unread.png": svg(
            "<path d='M3.4 2.4h7.2a1.8 1.8 0 0 1 1.8 1.8v7.4a1.8 1.8 0 0 1-1.8 1.8H3.4z'/>" +
            "<path d='M5.6 5.6h5M5.6 8h5M5.6 10.4h3.2'/>"
        ),
        // switch between the light and the dark palette (half-filled circle)
        "theme.png": svg(
            "<circle cx='8' cy='8' r='5.6'/>" +
            "<path d='M8 2.4a5.6 5.6 0 0 1 0 11.2z' fill='black' stroke='none'/>"
        ),
        // settings in the content toolbar
        "config.png": svg(
            "<circle cx='8' cy='8' r='2.3'/>" +
            "<path d='M8 1.9v1.7M8 12.4v1.7M1.9 8h1.7M12.4 8h1.7M3.7 3.7l1.2 1.2M11.1 11.1l1.2 1.2M12.3 3.7l-1.2 1.2M4.9 11.1l-1.2 1.2'/>"
        ),
        // refetch the source (two arrows in a circle)
        "save.png": svg(
            "<path d='M4.2 6.4A4 4 0 0 1 11 4.8'/>" +
            "<path d='M10.9 2.6v2.5H8.4'/>" +
            "<path d='M11.8 9.6A4 4 0 0 1 5 11.2'/>" +
            "<path d='M5.1 13.4v-2.5h2.5'/>"
        ),
        // feed homepage (globe)
        "external_hyperlink.png": svg(
            "<circle cx='8' cy='8' r='5.7'/>" +
            "<path d='M2.4 8h11.2'/>" +
            "<path d='M8 2.3c2.1 2.5 2.1 8.9 0 11.4'/>" +
            "<path d='M8 2.3c-2.1 2.5-2.1 8.9 0 11.4'/>"
        ),
        // broken feed
        "brokenFeed.png": svg(
            "<path d='M8 2.4l6 11.2H2z'/>" +
            "<path d='M8 6.4v3.1M8 11.4v.5'/>"
        ),
        // special rows: pinned / trash / feed
        "pinsource.png": svg(
            "<path d='M9.9 2.6l3.5 3.5-1.6.5-2.4 2.4-.2 2-1.5 1.5-2-2-3.4 3.4'/>" +
            "<path d='M6.8 6.7L9.9 9.8'/>"
        ),
        "trashsource.png": svg(
            "<path d='M2.9 4.4h10.2'/>" +
            "<path d='M6.3 4.4V2.9h3.4v1.5'/>" +
            "<path d='M4.4 4.4l.7 8.7h5.8l.7-8.7'/>"
        ),
        "feed.png": svg(
            "<circle cx='4.4' cy='11.6' r='1.5'/>" +
            "<path d='M3.2 7.4a5.4 5.4 0 0 1 5.4 5.4'/>" +
            "<path d='M3.2 3.4A9.4 9.4 0 0 1 12.6 12.8'/>"
        ),
    };

    /**
     * @method match
     * @param name {String} file name as listed in staticdb/actions.js
     * @return {String|null} data URI or null when there is no vector version
     */
    function match(name) {
        return ICONS[name] || null;
    }

    /**
     * Swaps every `[data-vector]` placeholder inside `root` for a vector mask.
     * Templates stay plain HTML: the shape lives here, the colour in CSS.
     * @method applyTo
     * @param root {Element|DocumentFragment}
     * @return {Number} how many placeholders were replaced
     */
    function applyTo(root) {
        if (!root || !root.querySelectorAll) {
            return 0;
        }
        let replaced = 0;
        root.querySelectorAll('[data-vector]').forEach(function (el) {
            const uri = match(el.getAttribute('data-vector'));
            if (!uri) {
                return;
            }
            el.style.setProperty('--icon', 'url("' + uri + '")');
            el.classList.add('vector-icon');
            replaced++;
        });
        return replaced;
    }

    return {
        match: match,
        applyTo: applyTo,
        list: ICONS,
    };
});
