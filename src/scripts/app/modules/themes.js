/**
 * @module App
 * @submodule modules/themes
 *
 * One source of truth for the palettes. A theme is a set of the Photon variables
 * the reader already paints with, so applying it re-colours every existing rule
 * without touching any of them.
 *
 * The values are set inline on <html>, which also reaches the article iframe:
 * apply() is called on that document too.
 */
define([], function () {
    const THEMES = [
        {
            id: "frost",
            mode: "light",
            label: "THEME_FROST",
            name: "Frost",
            swatches: ["#ffffff", "#101826", "#1f6feb"],
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            titleFont: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            vars: {
                "--white": "#ffffff",
                "--app-bg": "#f4f7fb",
                "--pane-bg": "#ffffff",
                "--grey-10": "#f4f7fb",
                "--grey-20": "#e9eff8",
                "--grey-30": "#dde5f0",
                "--grey-40": "#c3d0e2",
                "--grey-50": "#5b6b82",
                "--grey-60": "#45536a",
                "--grey-70": "#2e3a4d",
                "--grey-80": "#1a2333",
                "--grey-90": "#101826",
                "--blue-40": "#4f8ff7",
                "--blue-50": "#1f6feb",
                "--blue-50-a30": "rgba(31, 111, 235, 0.3)",
                "--blue-60": "#175fd0",
                "--blue-70": "#12489e",
                "--selection-bg": "#e6eefb",
                "--selection-fg": "#101826",
                "--accent-fg": "#ffffff",
                "--link-fg": "#4a5b73",
                "--link-rule": "#b7c2d2",
            },
        },
        {
            id: "paper",
            mode: "light",
            label: "THEME_PAPER",
            name: "Paper",
            swatches: ["#fffaef", "#2c2620", "#b4552d"],
            font: 'Georgia, "Times New Roman", serif',
            titleFont: 'Georgia, "Times New Roman", serif',
            vars: {
                "--white": "#fffaef",
                "--app-bg": "#f6f1e7",
                "--pane-bg": "#fffaef",
                "--grey-10": "#f6f1e7",
                "--grey-20": "#efe7d8",
                "--grey-30": "#e3d9c8",
                "--grey-40": "#cfc2ab",
                "--grey-50": "#6f6558",
                "--grey-60": "#5a5145",
                "--grey-70": "#443c33",
                "--grey-80": "#332c25",
                "--grey-90": "#2c2620",
                "--blue-40": "#c96f47",
                "--blue-50": "#b4552d",
                "--blue-50-a30": "rgba(180, 85, 45, 0.3)",
                "--blue-60": "#96431f",
                "--blue-70": "#7a3618",
                "--selection-bg": "#efe4d0",
                "--selection-fg": "#2c2620",
                "--accent-fg": "#fffaef",
                "--link-fg": "#6b5b4a",
                "--link-rule": "#cbbda6",
            },
        },
        {
            id: "sage",
            mode: "light",
            label: "THEME_SAGE",
            name: "Sage",
            swatches: ["#fbfdfa", "#1d2a22", "#3f7d5a"],
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            titleFont: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            vars: {
                "--white": "#fbfdfa",
                "--app-bg": "#f1f5f0",
                "--pane-bg": "#fbfdfa",
                "--grey-10": "#f1f5f0",
                "--grey-20": "#e6ede6",
                "--grey-30": "#d9e3da",
                "--grey-40": "#bfd0c2",
                "--grey-50": "#5d6f63",
                "--grey-60": "#4a5a4f",
                "--grey-70": "#37443b",
                "--grey-80": "#263129",
                "--grey-90": "#1d2a22",
                "--blue-40": "#5c9a75",
                "--blue-50": "#3f7d5a",
                "--blue-50-a30": "rgba(63, 125, 90, 0.3)",
                "--blue-60": "#33694a",
                "--blue-70": "#28533a",
                "--selection-bg": "#e2ecdf",
                "--selection-fg": "#1d2a22",
                "--accent-fg": "#ffffff",
                "--link-fg": "#4c5f52",
                "--link-rule": "#c2d2c6",
            },
        },
        {
            id: "coal",
            mode: "dark",
            label: "THEME_COAL",
            name: "Coal",
            swatches: ["#15171b", "#e7e9ee", "#7aa2f7"],
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            titleFont: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            vars: {
                "--white": "#1c1f25",
                "--app-bg": "#15171b",
                "--pane-bg": "#1c1f25",
                "--grey-10": "#1c1f25",
                "--grey-20": "#232730",
                "--grey-30": "#2a2f38",
                "--grey-40": "#3a414d",
                "--grey-50": "#9aa3b2",
                "--grey-60": "#b9c0cc",
                "--grey-70": "#d2d7e0",
                "--grey-80": "#e2e5ec",
                "--grey-90": "#e7e9ee",
                "--blue-40": "#96b6fa",
                "--blue-50": "#7aa2f7",
                "--blue-50-a30": "rgba(122, 162, 247, 0.3)",
                "--blue-60": "#6590e8",
                // blue-70 is only ever text (unvisited title and author), so on a
                // dark palette it must be light, not darker than blue-50.
                "--blue-70": "#a9c3fb",
                "--selection-bg": "#252b35",
                "--selection-fg": "#e7e9ee",
                "--accent-fg": "#15171b",
                "--link-fg": "#b9bfc9",
                "--link-rule": "#4a5058",
            },
        },
        {
            id: "midnight",
            mode: "dark",
            label: "THEME_MIDNIGHT",
            name: "Midnight",
            swatches: ["#0b1020", "#dce6ff", "#4cc3ff"],
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            titleFont: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            vars: {
                "--white": "#121a2e",
                "--app-bg": "#0b1020",
                "--pane-bg": "#121a2e",
                "--grey-10": "#121a2e",
                "--grey-20": "#17203a",
                "--grey-30": "#1f2b45",
                "--grey-40": "#2c3b5c",
                "--grey-50": "#8ea0c4",
                "--grey-60": "#a9b8d6",
                "--grey-70": "#c4cfe6",
                "--grey-80": "#d3dcf2",
                "--grey-90": "#dce6ff",
                "--blue-40": "#78d3ff",
                "--blue-50": "#4cc3ff",
                "--blue-50-a30": "rgba(76, 195, 255, 0.3)",
                "--blue-60": "#35a8e0",
                "--blue-70": "#8fd7ff",
                "--selection-bg": "#1a2540",
                "--selection-fg": "#dce6ff",
                "--accent-fg": "#0b1020",
                "--link-fg": "#aebbd6",
                "--link-rule": "#43506b",
            },
        },
        {
            id: "dusk",
            mode: "dark",
            label: "THEME_DUSK",
            name: "Dusk",
            swatches: ["#191918", "#eae7de", "#dd8b52"],
            // Dark theme: serif headings, sans-serif article text.
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            titleFont: 'Georgia, "Times New Roman", serif',
            vars: {
                "--white": "#212120",
                "--app-bg": "#191918",
                "--pane-bg": "#212120",
                "--grey-10": "#212120",
                "--grey-20": "#272726",
                "--grey-30": "#2f2f2d",
                "--grey-40": "#3c3c39",
                "--grey-50": "#9f9d96",
                "--grey-60": "#bab7ae",
                "--grey-70": "#cdcac1",
                "--grey-80": "#dedbd2",
                "--grey-90": "#eae7de",
                "--blue-40": "#e79d6d",
                "--blue-50": "#dd8b52",
                "--blue-50-a30": "rgba(221, 139, 82, 0.3)",
                "--blue-60": "#c1723c",
                "--blue-70": "#f0c19a",
                "--selection-bg": "#30302d",
                "--selection-fg": "#f2f0e9",
                "--accent-fg": "#191918",
                "--link-fg": "#bab7ae",
                "--link-rule": "#4c4b45",
            },
        },
    ];

    const DEFAULT_ID = "frost";

    function byId(id) {
        return THEMES.find((theme) => theme.id === id) || THEMES.find((theme) => theme.id === DEFAULT_ID);
    }

    /**
     * Re-colours a document. Works for the reader, the article iframe and any
     * other page that loads main.css.
     * @method apply
     * @param doc {Document}
     * @param id {String} theme id, unknown values fall back to the default
     * @return {Object} applied theme
     */
    function apply(doc, id) {
        const theme = byId(id);
        const root = doc.documentElement;
        root.dataset.theme = theme.id;
        Object.keys(theme.vars).forEach(function (name) {
            root.style.setProperty(name, theme.vars[name]);
        });
        root.style.setProperty("--article-font", theme.font);
        root.style.setProperty("--title-font", theme.titleFont || theme.font);
        return theme;
    }

    return {
        list: THEMES,
        defaultId: DEFAULT_ID,
        byId: byId,
        apply: apply,
    };
});
