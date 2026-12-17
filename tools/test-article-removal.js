'use strict';

// Exercise the real AMD view and selection mixin with a deterministic fake DOM.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
let frames = [];
let timers = [];
let mixin;
let list;
function View() {}
View.extend = function (methods) {
    function Child() {}
    Child.prototype = Object.assign(Object.create(this.prototype), methods);
    Child.extend = this.extend;
    return Child;
};
const context = {
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    setTimeout: (fn) => { timers.push(fn); },
    window: {frames: {}, requestIdleCallback: () => {}},
    bg: {settings: {get: () => false}},
    app: {trigger: (name) => events.push(name)},
    define: (deps, factory) => {
        if (typeof deps === 'function') mixin = deps();
        else list = factory({View}, function Groups() { this.reset = () => {}; }, {},
            function GroupView() {}, function ItemView() {}, mixin, {});
    },
};
vm.runInNewContext(fs.readFileSync('src/scripts/app/mixins/selectable.js', 'utf8'), context);
vm.runInNewContext(fs.readFileSync('src/scripts/app/views/articleList.js', 'utf8'), context);
let events;
function setup(names, selected, anchor, hiddenNames = []) {
    frames = []; timers = []; events = [];
    const view = Object.create(list);
    view.nextFrame = null; view.nextFrameStore = []; view.selectedItems = [];
    view.views = []; view.currentRenderId = 0;
    const children = [];
    view.el = {
        id: 'article-list', children,
        get firstChild() { return children[0]; },
        removeChild(el) { children.splice(children.indexOf(el), 1); el.parentNode = null; },
        querySelector(selector) { return children.find((el) => selector === '.last-selected' ? el.classList.contains('last-selected') : el.matches(selector)) || null; },
        querySelectorAll(selector) { return children.filter((el) => selector === '.selected' && el.classList.contains('selected')); },
    };
    const rows = {};
    names.forEach((name) => {
        const classes = new Set(['articles-list-item']);
        if (selected.includes(name)) classes.add('selected');
        if (name === anchor) classes.add('last-selected');
        if (hiddenNames.includes(name)) classes.add('hidden');
        const el = {hidden: false, parentNode: view.el,
            classList: {contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c)},
            get previousElementSibling() { return children[children.indexOf(this) - 1] || null; },
            get nextElementSibling() { return children[children.indexOf(this) + 1] || null; },
            matches(selector) {
                return classes.has('articles-list-item') && selector.includes('articles-list-item') &&
                    (!selector.includes(':not([hidden])') || !this.hidden) &&
                    (!selector.includes(':not(.hidden)') || !classes.has('hidden'));
            },
            getAttribute: () => null, focus() {},
        };
        const row = {name, el, clearEvents() {}, remove() { if (el.parentNode) el.parentNode.removeChild(el); }};
        el.view = row; rows[name] = row; children.push(el); view.views.push(row);
        if (selected.includes(name)) view.selectedItems.push(row);
    });
    view.selectPivot = rows[anchor] || null;
    view.trigger = (name, row) => events.push(name + ':' + row.name);
    return {view, rows, children};
}
function flush() { while (frames.length) frames.shift()(); while (timers.length) timers.shift()(); }
function selected(view) { return Array.from(view.selectedItems, (v) => v.name); }
{
    const {view, rows} = setup(['a', 'b', 'c'], ['b'], 'b');
    view.destroyItem(rows.a); flush();
    assert.deepStrictEqual(selected(view), ['b']); assert.deepStrictEqual(events, []);
}
{
    const {view, rows} = setup(['a', 'b', 'c', 'd'], ['b'], 'b');
    view.destroyItem(rows.b); view.destroyItem(rows.c); flush();
    assert.deepStrictEqual(selected(view), ['d']); assert.deepStrictEqual(events, ['pick:d']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['c'], 'c');
    view.destroyItem(rows.b); view.destroyItem(rows.c); flush();
    assert.deepStrictEqual(selected(view), ['a']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a', 'b'], 'b');
    view.destroyItem(rows.b); flush();
    assert.deepStrictEqual(selected(view), ['a']); assert.deepStrictEqual(events, ['pick:a']);
    assert.strictEqual(rows.a.el.classList.contains('last-selected'), true);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a', 'b', 'c'], 'c');
    view.destroyItem(rows.a); flush();
    assert.deepStrictEqual(selected(view), ['b', 'c']); assert.deepStrictEqual(events, []);
}
{
    const {view, rows} = setup(['a', 'b'], ['a', 'b'], 'b');
    view.destroyBatch(view.selectedItems, view.destroyItem); flush();
    assert.deepStrictEqual(selected(view), []); assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a'], ['a'], 'a');
    view.destroyItem(rows.a); view.destroyItem(rows.a); flush();
    assert.deepStrictEqual(selected(view), []); assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b'], ['a'], 'a');
    view.destroyItem(rows.a);
    view.addItems([]);
    flush();
    assert.deepStrictEqual(selected(view), []); assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a'], 'a');
    view.destroyItem(rows.a);
    frames.shift()();
    view.select(rows.c);
    flush();
    assert.deepStrictEqual(selected(view), ['c']); assert.deepStrictEqual(events, ['pick:c']);
}
{
    const {view, rows} = setup(['a', 'b'], ['a'], 'a');
    view.destroyItem(rows.a);
    frames.shift()();
    view.addItems([]);
    flush();
    assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a', 'b'], 'b');
    view.destroyItem(rows.b);
    frames.shift()();
    view.select(rows.c);
    flush();
    assert.deepStrictEqual(events, ['pick:c']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a', 'b'], 'b');
    view.select(rows.b, {ctrlKey: true});
    assert.deepStrictEqual(selected(view), ['a']);
    assert.strictEqual(view.el.querySelector('.last-selected'), null);
    view.destroyBatch(view.selectedItems, view.destroyItem); flush();
    assert.deepStrictEqual(selected(view), ['b']);
    assert.deepStrictEqual(events, ['pick:b']);
}
{
    const {view, rows} = setup(['a', 'b'], ['a', 'b'], 'b');
    view.select(rows.b, {ctrlKey: true});
    view.destroyItem(rows.b);
    view.destroyBatch(view.selectedItems, view.destroyItem); flush();
    assert.deepStrictEqual(selected(view), []);
    assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b'], [], null);
    view.select(rows.a);
    view.addItems([]);
    flush();
    assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b'], ['a'], 'a');
    view.select(rows.b, {shiftKey: true}, true);
    view.addItems([]);
    flush();
    assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a'], 'a');
    rows.b.el.classList.add('hidden');
    view.destroyItem(rows.a); flush();
    assert.deepStrictEqual(selected(view), ['c']);
    assert.deepStrictEqual(events, ['pick:c']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['c'], 'c');
    rows.b.el.classList.add('hidden');
    view.destroyItem(rows.c); flush();
    assert.deepStrictEqual(selected(view), ['a']);
    assert.deepStrictEqual(events, ['pick:a']);
}
{
    const {view, rows} = setup(['a', 'b'], ['a'], 'a');
    rows.b.el.classList.add('hidden');
    view.destroyItem(rows.a); flush();
    assert.deepStrictEqual(selected(view), []);
    assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const {view, rows} = setup(['a', 'b', 'c'], ['a', 'b'], 'b');
    rows.a.el.classList.add('hidden');
    view.destroyItem(rows.b); flush();
    assert.deepStrictEqual(selected(view), ['c']);
    assert.deepStrictEqual(events, ['pick:c']);
    assert.strictEqual(rows.a.el.classList.contains('last-selected'), false);
}
{
    // Search hides rows with the `.hidden` class; keyboard navigation must skip
    // them as well, otherwise the pane opens an article missing from the list.
    const {view} = setup(['a', 'b', 'c'], ['a'], 'a', ['b']);
    view.selectNextSelectable();
    flush();
    assert.deepStrictEqual(selected(view), ['c']);
    assert.deepStrictEqual(events, ['pick:c']);
}
console.log('PASS: article removal selection, batches, multi-select, duplicates and stale views');
