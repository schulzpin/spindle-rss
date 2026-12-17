/**
 * Minimal WebDriver BiDi client for the smoke run.
 * Firefox answers `web-ext run --args='--remote-debugging-port=N'` on
 * ws://127.0.0.1:N/session - it does not speak CDP, so /json/list is a 404.
 */
"use strict";

class Bidi {
    constructor(url) {
        this.url = url;
        this.ws = null;
        this.seq = 0;
        this.pending = new Map();
        this.logs = [];
        this.events = [];
        this.subscribed = false;
    }

    connect(timeoutMs = 20000) {
        return new Promise((resolve, reject) => {
            const started = Date.now();
            const attempt = () => {
                const ws = new WebSocket(this.url);
                ws.onopen = () => {
                    this.ws = ws;
                    resolve();
                };
                ws.onerror = () => {
                    try {
                        ws.close();
                    } catch (e) {
                        /* ignore */
                    }
                    if (Date.now() - started > timeoutMs) {
                        reject(new Error("BiDi endpoint did not open: " + this.url));
                        return;
                    }
                    setTimeout(attempt, 500);
                };
                ws.onmessage = (event) => this._onMessage(event);
            };
            attempt();
        });
    }

    _onMessage(event) {
        let message;
        try {
            message = JSON.parse(event.data);
        } catch (e) {
            return;
        }
        if (message.type === "event") {
            if (message.method === "log.entryAdded") {
                this.logs.push({
                    level: message.params.level || message.params.type || "info",
                    text: String(message.params.text || "")
                });
            } else if (message.method === "browsingContext.navigationStarted") {
                this.events.push("nav " + String(message.params.url || "").slice(-40));
            } else if (message.method === "browsingContext.contextDestroyed") {
                this.events.push("destroyed " + String(message.params.context || "").slice(0, 8));
            }
            return;
        }
        const pending = this.pending.get(message.id);
        if (!pending) {
            return;
        }
        this.pending.delete(message.id);
        if (message.type === "error") {
            pending.reject(new Error(message.error + " (" + JSON.stringify(message.message || "") + ")"));
        } else {
            pending.resolve(message.result);
        }
    }

    send(method, params = {}) {
        const id = ++this.seq;
        this.ws.send(JSON.stringify({ id, method, params }));
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            setTimeout(() => {
                if (this.pending.has(id)) {
                    this.pending.delete(id);
                    reject(new Error("timeout: " + method));
                }
            }, 60000);
        });
    }

    async start() {
        await this.connect();
        // A browser left over from a previous run keeps one session open, and
        // Firefox allows exactly one.
        try {
            await this.send("session.end", {});
        } catch (e) {
            /* no session to close */
        }
        await this.send("session.new", { capabilities: {} });
        try {
            await this.send("session.subscribe", {
                events: ["log.entryAdded", "browsingContext.navigationStarted", "browsingContext.contextDestroyed"]
            });
            this.subscribed = true;
        } catch (e) {
            this.subscribed = false;
        }
    }

    async contexts() {
        const tree = await this.send("browsingContext.getTree", {});
        return tree.contexts || [];
    }

    async findContext(predicate) {
        const all = await this.contexts();
        return all.find(predicate) || null;
    }

    /**
     * The reader tab, not an error page that merely shares its URL: a failed
     * moz-extension load keeps the address but has no AMD runtime.
     */
    async findReader() {
        const candidates = (await this.contexts()).filter((context) => context.url.indexOf("/rss.html") !== -1);
        for (const candidate of candidates) {
            const probe = await this.evalIn(
                candidate,
                `JSON.stringify({ ok: typeof requirejs === "function" && !!(document.body && document.body.innerHTML.length > 0) })`
            ).catch(() => null);
            if (probe && probe.ok) {
                return candidate;
            }
        }
        return candidates[0] || null;
    }

    async evalIn(context, expression) {
        const result = await this.send("script.evaluate", {
            expression,
            target: { context: typeof context === "string" ? context : context.context },
            awaitPromise: true
        });
        if (result.type === "exception") {
            return { __exception: JSON.stringify(result.exceptionDetails || {}).slice(0, 400) };
        }
        const value = result.result ? result.result.value : undefined;
        if (typeof value !== "string") {
            return value;
        }
        try {
            return JSON.parse(value);
        } catch (e) {
            return value;
        }
    }

    async reload(context) {
        await this.send("browsingContext.reload", {
            context: typeof context === "string" ? context : context.context,
            wait: "complete"
        });
    }

    async end() {
        try {
            await this.send("session.end", {});
        } catch (e) {
            /* ignore */
        }
        if (this.ws) {
            try {
                this.ws.close();
            } catch (e) {
                /* ignore */
            }
        }
    }
}

module.exports = { Bidi };
