/**
 * Allowlist HTML sanitizer for article bodies coming from feeds.
 *
 * Feed content is untrusted: it lands inside the reader (and inside the
 * sandbox iframe) as HTML, so a `<script>`, an `onerror=` handler or a
 * `javascript:` link would run with the extension's own privileges.
 * Instead of trusting the content-security policy, we strip everything the
 * reader does not need to render an article.
 *
 * @module App
 * @submodule helpers/safeHtml
 */
define(function () {
    const ALLOWED_TAGS = new Set([
        "a", "abbr", "article", "aside", "b", "big", "blockquote", "br", "caption",
        "center", "cite", "code", "col", "colgroup", "dd", "del", "details",
        "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "footer", "h1",
        "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "ins", "kbd",
        "li", "main", "mark", "nav", "ol", "p", "picture", "pre", "q", "s",
        "samp", "section", "small", "source", "span", "strike", "strong", "sub",
        "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time",
        "tr", "u", "ul", "var", "video", "audio", "track",
    ]);

    // Dropped together with everything inside them.
    const DROPPED_TAGS = [
        "script", "style", "iframe", "object", "embed", "applet", "form", "input",
        "button", "select", "option", "textarea", "label", "fieldset", "link",
        "meta", "base", "svg", "math", "noscript", "template", "frame",
        "frameset", "canvas", "portal",
    ];
    const DROPPED_SELECTOR = DROPPED_TAGS.join(",");
    const DROPPED_SET = new Set(DROPPED_TAGS);

    const ALLOWED_ATTRS = new Set([
        "class", "id", "title", "lang", "dir", "style", "align", "valign",
        "href", "src", "srcset", "sizes", "alt", "width", "height", "border",
        "colspan", "rowspan", "span", "start", "type", "datetime", "cite",
        "poster", "controls", "loading", "referrerpolicy", "rel", "target",
        "name", "open", "value", "cellpadding", "cellspacing", "scope",
        "headers", "abbr", "summary", "media", "kind", "srclang", "label",
        "default",
    ]);

    const URL_ATTRS = new Set(["href", "src", "srcset", "poster", "cite"]);

    // Word and other editors wrap paragraphs in tags nobody needs; those
    // wrappers are unpacked so their children survive as real blocks.
    const MAX_UNWRAP_ROUNDS = 10;
    const MAX_DEPTH = 200;

    /**
     * Drops whitespace and control characters.
     *
     * `java\tscript:` and `java\u0000script:` are working bypasses of a naive
     * scheme check, so they are removed before the protocol is inspected.
     * Written as a loop on purpose: a regular expression with a control
     * character range is exactly the kind of thing that hides bugs.
     */
    function stripControlChars(value) {
        const source = String(value || "");
        let result = "";
        for (let i = 0; i < source.length; i++) {
            const code = source.charCodeAt(i);
            const isControl =
                code <= 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f);
            if (!isControl) {
                result += source[i];
            }
        }
        return result;
    }

    function normalize(value) {
        return stripControlChars(value).toLowerCase();
    }

    /**
     * Returns the URL if it is safe to put into href/src, otherwise "".
     * `data:` is allowed only for images, because feeds inline logos that way.
     */
    function safeUrl(value) {
        const raw = String(value || "").trim();
        if (!raw) {
            return "";
        }
        const normalized = normalize(raw);
        if (/^(javascript|vbscript|file):/.test(normalized)) {
            return "";
        }
        if (/^data:/.test(normalized)) {
            return /^data:image\//.test(normalized) ? raw : "";
        }
        return raw;
    }

    /**
     * `srcset` carries several URLs; every candidate has to pass.
     */
    function safeSrcset(value) {
        const raw = String(value || "").trim();
        if (!raw) {
            return "";
        }
        const candidates = raw.split(",").map((candidate) => candidate.trim());
        const safe = candidates.filter((candidate) => {
            const url = candidate.split(/\s+/)[0];
            return url && safeUrl(url) === url;
        });
        return safe.join(", ");
    }

    function isStyleSafe(value) {
        const normalized = normalize(value);
        if (!normalized) {
            return false;
        }
        return !/expression\(|javascript:|vbscript:|behavior:|-moz-binding|@import/.test(
            normalized
        );
    }

    function cleanElement(element) {
        Array.from(element.attributes).forEach((attribute) => {
            const name = attribute.name.toLowerCase();
            let keep = ALLOWED_ATTRS.has(name);

            if (keep && URL_ATTRS.has(name)) {
                const cleaned =
                    name === "srcset"
                        ? safeSrcset(attribute.value)
                        : safeUrl(attribute.value);
                if (cleaned) {
                    element.setAttribute(name, cleaned);
                } else {
                    keep = false;
                }
            }
            if (keep && name === "style" && !isStyleSafe(attribute.value)) {
                keep = false;
            }
            if (!keep) {
                element.removeAttribute(attribute.name);
            }
        });
    }

    /**
     * Replaces unknown wrappers with their children, round by round.
     * `replaceWith(textContent)` would be simpler, but it fuses paragraphs
     * together: Word exports (`<o:p>`) would lose every break.
     */
    function unwrapUnknownTags(root) {
        for (let round = 0; round < MAX_UNWRAP_ROUNDS; round++) {
            const wrappers = Array.from(root.querySelectorAll("*")).filter(
                (element) => {
                    const tag = element.tagName.toLowerCase();
                    return !ALLOWED_TAGS.has(tag) && !DROPPED_SET.has(tag);
                }
            );
            if (!wrappers.length) {
                return;
            }
            wrappers.forEach((element) => {
                const fragment = document.createDocumentFragment();
                while (element.firstChild) {
                    fragment.appendChild(element.firstChild);
                }
                element.replaceWith(fragment);
            });
        }
        // Still nested after ten rounds: keep the text, drop the markup.
        Array.from(root.querySelectorAll("*"))
            .filter((element) => {
                const tag = element.tagName.toLowerCase();
                return !ALLOWED_TAGS.has(tag) && !DROPPED_SET.has(tag);
            })
            .forEach((element) => {
                element.replaceWith(
                    document.createTextNode(element.textContent || "")
                );
            });
    }

    function cleanTree(element, depth) {
        if (depth > MAX_DEPTH) {
            // Absurd nesting: keep the text, drop the markup.
            element.textContent = element.textContent || "";
            return;
        }
        Array.from(element.children).forEach((child) => {
            cleanElement(child);
            cleanTree(child, depth + 1);
        });
    }

    /**
     * @param html {String} untrusted article HTML
     * @returns {String} the same markup with scripts, handlers, frames,
     *          forms and unsafe URLs removed
     */
    function sanitizeHtml(html) {
        const source = String(html || "");
        if (!source.trim()) {
            return "";
        }
        const parsed = new DOMParser().parseFromString(
            '<div id="smart-rss-sanitize-root">' + source + "</div>",
            "text/html"
        );
        const root = parsed.getElementById("smart-rss-sanitize-root");
        if (!root) {
            return "";
        }

        // 1. drop dangerous subtrees (script/style/frames/foreign content)
        Array.from(root.querySelectorAll(DROPPED_SELECTOR)).forEach(
            (element) => {
                element.remove();
            }
        );

        // 2. unpack editor markup so paragraphs keep their structure
        unwrapUnknownTags(root);

        // 3. strip unsafe attributes and cap the nesting depth
        cleanTree(root, 0);

        return root.innerHTML;
    }

    return {
        sanitizeHtml: sanitizeHtml,
        safeUrl: safeUrl,
        safeSrcset: safeSrcset,
    };
});
