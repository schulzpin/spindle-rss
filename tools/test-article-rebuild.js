'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
let list, mixin, idle = [], timers = [], content = null, events = [];
function View() {}
View.extend = function (methods) { function Child() {} Child.prototype = Object.assign(Object.create(this.prototype), methods); Child.extend = this.extend; return Child; };
class Element {
    constructor() { this.parentNode = null; this.attrs = {}; this.classes = new Set(); this.classList = {add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c)}; }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] || null; }
    insertAdjacentElement(where, el) { const p = this.parentNode; const i = p.children.indexOf(this); p.children.splice(i + (where === 'afterend' ? 1 : 0), 0, el); el.parentNode = p; }
    get previousElementSibling() { const p = this.parentNode; if (!p) { return null; } const i = p.children.indexOf(this); return i > 0 ? p.children[i - 1] : null; }
    get nextElementSibling() { const p = this.parentNode; if (!p) { return null; } const i = p.children.indexOf(this); return i >= 0 && i + 1 < p.children.length ? p.children[i + 1] : null; }
}
class ItemView { constructor({model}) { this.model = model; this.el = new Element(); this.el.view = this; this.el.classes.add('articles-list-item'); this.el.setAttribute('role', 'option'); } render() { return this; } clearEvents() {} }
const models = [];
let autoSelect = true;
// Mirrors src/scripts/bgprocess/collections/Items.js: primary key (string-lexicographic,
// like getS), then the sortBy2 tie-breaker; 'desc' negates the result.
const sortState = { by: 'date', order: 'desc', by2: 'title', order2: 'asc' };
const getS = (value) => String(value).toLowerCase();
const spaceship = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
const compareItems = (a, b, tie) => {
    const key = tie ? sortState.by2 : sortState.by;
    const order = tie ? sortState.order2 : sortState.order;
    const val = spaceship(getS(a.get(key)), getS(b.get(key)));
    if (val === 0) { return tie ? 0 : compareItems(a, b, true); }
    return order === 'desc' ? -val : val;
};
const bg = {items: {where: filter => models.filter(m => Object.keys(filter).every(k => m.get(k) === filter[k])), comparator: compareItems}, settings: {get: k => (k === 'sortBy' ? 'date' : false)}, getBoolean: k => (k === 'selectFirstArticle' ? autoSelect : false)};
const groupState = { keys: new Set() };
function GroupsStub() {
    this.reset = () => groupState.keys.clear();
    this.get = (key) => (groupState.keys.has(key) ? { key: key } : undefined);
    this.add = (model, opt) => {
        groupState.keys.add(model.groupKey);
        const el = new Element();
        el.classes.add('date-group');
        el.view = { model: model };
        opt.before.insertAdjacentElement('beforebegin', el);
    };
}
function GroupStub(group) { this.groupKey = group.groupKey; this.title = group.title; this.date = group.date; }
GroupStub.getGroup = (date) => ({ groupKey: 'g' + Math.floor(Number(date) / 86400000), title: 'G', date: date });
function GroupViewStub() { this.el = new Element(); this.el.classes.add('date-group'); }
GroupViewStub.prototype.render = function () { return this; };
const context = {bg, app: {trigger: (n, data) => { events.push(n); if (n === 'select:article-list') content = data.value; if (n === 'no-items:article-list') content = null; }, actions: {execute() {}}}, window: {frames: {}, requestIdleCallback: fn => idle.push(fn)}, setTimeout: fn => timers.push(fn), document: {querySelector: () => ({value: ''}), querySelectorAll: () => []}, define: (deps, factory) => { if (typeof deps === 'function') mixin = deps(); else list = factory({View}, GroupsStub, GroupStub, GroupViewStub, ItemView, mixin, {}); }};
vm.runInNewContext(fs.readFileSync('src/scripts/app/mixins/selectable.js', 'utf8'), context);
vm.runInNewContext(fs.readFileSync('src/scripts/app/views/articleList.js', 'utf8'), context);
function model(id, sourceID) { return {id, attrs: {sourceID, trashed: false, unread: true, visited: true, date: 0, title: id}, collection: models, get(k) { return this.attrs[k]; }, query(filter) { return Object.keys(filter).every(k => this.get(k) === filter[k]); }}; }
function item(id, sourceID, date, title) { const m = model(id, sourceID); m.attrs.date = date; m.attrs.title = title || id; return m; }
function rowIds(v) { return Array.from(v.el.children.filter(e => e.classes.has('articles-list-item')), e => e.view.model.id); }
function setup() {
    idle = []; timers = []; content = null; events = []; models.length = 0;
    const v = Object.create(list); v.views = []; v.selectedItems = []; v.currentRenderId = 0; v.unreadOnly = false;
    v.el = {id: 'article-list', children: [], get firstChild() { return this.children[0]; }, removeChild(el) { this.children.splice(this.children.indexOf(el), 1); el.parentNode = null; }, insertAdjacentElement(_, el) { this.children.push(el); el.parentNode = this; }, querySelector(s) { return this.children.find(e => s === '.last-selected' && e.classes.has('last-selected')) || null; }, querySelectorAll(s) { return this.children.filter(e => s === '.selected' ? e.classes.has('selected') : (s === '.articles-list-item' ? e.classes.has('articles-list-item') : false)); }};
    v.trigger = (name, row) => { if (name === 'pick') { v.pickedModel = row.model; content = row.model.id; events.push('pick:' + content); } };
    return v;
}
function flushIdle() { while (idle.length) idle.shift()(); }
function flushTimers() { while (timers.length) timers.shift()(); }
function data(feed) { return {feeds: [feed], filter: {trashed: false}}; }
function selected(v) { return Array.from(v.selectedItems, row => row.model.id); }
{
    const v = setup(), old = model('repro-1', 1), fresh = model('new', 1); models.push(old);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers(); assert.strictEqual(content, 'repro-1');
    v.handleNewSelected(data(1)); models.push(fresh); v.addItem(fresh); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['repro-1']); assert.strictEqual(content, 'repro-1');
    assert.strictEqual(v.views.filter(row => row.model === fresh).length, 1);
}
{
    // A first load must select the first row as soon as the first block is on
    // screen: the reading pane cannot wait for every page of 100 rows.
    const v = setup();
    for (let i = 0; i < 150; i++) models.push(model('page' + i, 1));
    v.handleNewSelected(data(1));
    idle.shift()();
    flushTimers();
    assert.deepStrictEqual(selected(v), ['page0']);
    assert.strictEqual(content, 'page0');
    flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['page0']);
}
{
    // A row picked while the blocks are still streaming must survive the end of
    // the rebuild; the snapshot may not drag the reader back.
    const v = setup();
    for (let i = 0; i < 150; i++) models.push(item('stream' + i, 1, 1000000 - i, 'stream' + i));
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.strictEqual(content, 'stream0');
    v.handleNewSelected(data(1));          // same feed: a rebuild that restores
    idle.shift()();                        // first block of 100 rows is on screen
    const pickedRow = v.views.find((row) => row.model.id === 'stream8');
    assert.ok(pickedRow, 'stream8 should be in the list');
    v.select(pickedRow);
    flushTimers();
    assert.strictEqual(content, 'stream8');
    flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['stream8']);
    assert.strictEqual(content, 'stream8');
}
{
    const v = setup(), a = model('a', 1), b = model('b', 2); models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers(); v.handleNewSelected(data(2)); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['b']); assert.strictEqual(content, 'b');
}
{
    const v = setup(), a = model('a', 1), b = model('b', 2); models.push(a, b);
    v.handleNewSelected(data(1)); v.handleNewSelected(data(2)); flushIdle(); flushTimers();
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), ['b']); assert.strictEqual(content, 'b');
}
{
    const v = setup(), a = model('a', 1); models.push(a);
    v.handleNewSelected(data(1)); v.handleNewSelected(data(2)); flushIdle(); flushTimers();
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), []); assert.deepStrictEqual(events, ['no-items:article-list']);
}
{
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.handleNewSelected(data(1)); v.addItem(b); v.addItem(b); flushIdle(); flushTimers();
    assert.strictEqual(v.views.filter(row => row.model === b).length, 1);
}
{
    const v = setup();
    for (let i = 0; i < 101; i++) models.push(model('a' + i, 1));
    v.handleNewSelected(data(1)); idle.shift()();
    v.handleNewSelected(data(2)); flushIdle(); flushTimers();
    assert.strictEqual(v.views.length, 0); assert.strictEqual(content, null);
}
{
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    v.select(v.views[1], {ctrlKey: true});
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['a', 'b']);
    assert.strictEqual(v.selectPivot.model, b);
}
{
    const v = setup(), a = model('repro-1', 1), b = model('repro-2', 1), arrival = model('arrival', 1);
    v.trigger = (name, row) => { if (name === 'pick') v.handlePick(row); };
    models.push(a, b);
    v.currentData = data(1);
    v.addItems([a, b]); flushIdle(); flushTimers();
    v.select(v.views[1]);
    const latePick = timers.shift();
    v.select(v.views[0]); flushTimers();
    assert.strictEqual(content, 'repro-1');
    v.handleNewSelected(data(1)); models.push(arrival); v.addItem(arrival);
    assert.strictEqual(content, 'repro-1');
    flushIdle(); latePick(); flushTimers();
    assert.deepStrictEqual(selected(v), ['repro-1']);
    assert.strictEqual(content, 'repro-1');
    assert.strictEqual(v.views.length, 3);
}
{
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    v.select(v.views[1], {ctrlKey: true});
    models.splice(models.indexOf(b), 1);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['a']); assert.strictEqual(content, 'a');
    // The pane already shows `a`, so the anchor moves to it without a second
    // pick: otherwise "select all" plus any rebuild would jump the reader.
    assert.strictEqual(events.filter(e => e === 'pick:a').length, 1);
    assert.deepStrictEqual([...v.el.children].filter(row => row.el ? row.el.classes.has('last-selected') : row.classes.has('last-selected')).length, 1);
}
{
    const v = setup(), a = model('a', 1); models.push(a); v.unreadOnly = true;
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    const read = model('read', 1), trash = model('trash', 1);
    read.attrs.unread = false; trash.attrs.trashed = true;
    v.addItem(read); v.addItem(trash);
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), ['a']);
}
{
    const v = setup(), a = model('repro-1', 1), b = model('repro-2', 1); models.push(a, b); v.unreadOnly = true;
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    a.attrs.unread = false;
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['repro-1']); assert.strictEqual(content, 'repro-1');
}
// Snapshots must be revalidated when their idle callback actually runs.
for (const state of ['destroyed', 'deleted', 'trashed']) {
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.handleNewSelected(data(1));
    if (state === 'destroyed') { models.splice(0, 1); a.collection = null; }
    else a.attrs[state] = true;
    flushIdle(); flushTimers();
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), ['b'], state);
}
{
    const v = setup(), a = model('selected', 1), b = model('other', 1); models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    v.handleNewSelected(data(1)); a.attrs.trashed = true;
    flushIdle(); flushTimers();
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), ['other']);
    assert.deepStrictEqual(selected(v), ['other']);
}
{
    const v = setup(), a = model('trash', 1); a.attrs.trashed = true; models.push(a);
    v.currentData = {feeds: [], name: 'trash', filter: {trashed: true}};
    v.addItems([a]); flushIdle(); flushTimers();
    assert.deepStrictEqual(Array.from(v.views, row => row.model.id), ['trash']);
}
{
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.trigger = (name, row) => { if (name === 'pick') v.handlePick(row); };
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    v.select(v.views[1]);
    v.handleNewSelected(data(1)); flushTimers(); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), ['b']); assert.strictEqual(content, 'b');
}
{
    const v = setup(), a = model('a', 1), b = model('b', 1); models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    autoSelect = false; models.splice(0, 1); a.collection = null;
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(selected(v), []);
    assert.ok(events.includes('no-items:article-list')); assert.strictEqual(content, null);
    autoSelect = true;
}
// Insertion order: a new row must land where the comparator puts it, not one
// slot lower, and this.views must match the DOM after every insertion.
{
    const v = setup();
    const a = item('a', 1, 3000, 'A'), b = item('b', 1, 2000, 'B');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(rowIds(v), ['a', 'b']);

    const newest = item('new', 1, 4000, 'New');
    models.push(newest); v.addItem(newest);
    assert.deepStrictEqual(rowIds(v), ['new', 'a', 'b']);
    assert.deepStrictEqual(Array.from(v.views, r => r.model.id), ['new', 'a', 'b']);
}
{
    const v = setup();
    const a = item('a', 1, 3000, 'A'), b = item('b', 1, 1000, 'B');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();

    const middle = item('mid', 1, 2000, 'Mid');
    models.push(middle); v.addItem(middle);
    assert.deepStrictEqual(rowIds(v), ['a', 'mid', 'b']);
    assert.deepStrictEqual(Array.from(v.views, r => r.model.id), rowIds(v));
}
{
    const v = setup();
    const a = item('a', 1, 3000, 'A'), b = item('b', 1, 2000, 'B');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();

    const oldest = item('old', 1, 1000, 'Old');
    models.push(oldest); v.addItem(oldest);
    assert.deepStrictEqual(rowIds(v), ['a', 'b', 'old']);
    assert.deepStrictEqual(Array.from(v.views, r => r.model.id), rowIds(v));
}
{
    // Equal dates fall back to the sortBy2 key (title asc in the defaults).
    const v = setup();
    const a = item('a', 1, 3000, 'Alpha'), b = item('b', 1, 3000, 'Zulu');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    assert.deepStrictEqual(rowIds(v), ['a', 'b']);

    const mike = item('mike', 1, 3000, 'Mike');
    models.push(mike); v.addItem(mike);
    assert.deepStrictEqual(rowIds(v), ['a', 'mike', 'b']);
}
{
    // An arrival must not steal the article being read.
    const v = setup();
    const a = item('a', 1, 3000, 'A'), b = item('b', 1, 2000, 'B');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    v.select(v.views[1]);
    flushTimers();
    assert.strictEqual(content, 'b');

    const newest = item('new', 1, 4000, 'New');
    models.push(newest); v.addItem(newest);
    flushTimers();
    assert.deepStrictEqual(rowIds(v), ['new', 'a', 'b']);
    assert.deepStrictEqual(selected(v), ['b']);
    assert.strictEqual(content, 'b');
}
{
    // A fresh item that opens a NEW section must land above the header of the
    // section below it, not between that header and its first row.
    const v = setup();
    const base = 1700000000000;
    const day = 86400000;
    const a = item('a', 1, base - day, 'A'), b = item('b', 1, base - 2 * day, 'B');
    models.push(a, b);
    v.handleNewSelected(data(1)); flushIdle(); flushTimers();
    const beforeInsert = Array.from(v.el.children, (el) => (el.classes.has('date-group') ? 'group' : el.view.model.id));
    assert.deepStrictEqual(beforeInsert, ['group', 'a', 'group', 'b']);

    const fresh = item('fresh', 1, base, 'Fresh');
    models.push(fresh); v.addItem(fresh);
    const afterInsert = Array.from(v.el.children, (el) => (el.classes.has('date-group') ? 'group' : el.view.model.id));
    assert.deepStrictEqual(afterInsert, ['group', 'fresh', 'group', 'a', 'group', 'b']);
    assert.deepStrictEqual(rowIds(v), ['fresh', 'a', 'b']);
}
console.log('PASS: article rebuild race, feed switch, insertion order and stale idle callbacks');