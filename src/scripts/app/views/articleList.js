/**
 * @module App
 * @submodule views/articleList
 */
define([
        'backbone', 'collections/Groups', 'models/Group', 'views/GroupView',
        'views/ItemView', 'mixins/selectable', 'modules/Locale'
    ],
    function (BB, Groups, Group, GroupView, ItemView, selectable, Locale) {

        const groups = new Groups();

        /**
         * List of articles
         * @class ArticleListView
         * @constructor
         * @extends Backbone.View
         */
        let ArticleListView = BB.View.extend({

            /**
             * Tag name of article list element
             * @property tagName
             * @default 'div'
             * @type String
             */
            tagName: 'div',

            /**
             * ID of article list
             * @property id
             * @default 'article-list'
             * @type String
             */
            id: 'article-list',

            /**
             * Class of article views
             * @property itemClass
             * @default 'item'
             * @type string
             */
            itemClass: 'articles-list-item',

            /**
             * Unordered list of all article views
             * @property views
             * @default []
             * @type Array
             */
            views: [],

            /**
             * Data received from feedList about current selection (feed ids, name of special, filter, unreadOnly)
             * @property currentData
             * @default { feeds: [], name: 'all-feeds', filter: { trashed: false}, unreadOnly: false }
             * @type Object
             */
            currentData: {
                feeds: [],
                name: 'all-feeds',
                filter: {trashed: false},
                unreadOnly: false
            },

            /**
             * Flag to prevent focusing more items in one tick
             * @property noFocus
             * @default false
             * @type Boolean
             */
            noFocus: false,

            currentRenderId: 0,

            events: {
                // 'dragstart .articles-list-item': 'handleDragStart',
                'mousedown .articles-list-item': 'handleMouseDown',
                'click .articles-list-item': 'handleClick',
                'mouseup .articles-list-item': 'handleMouseUp',
                'dblclick .articles-list-item': 'handleItemDblClick',
                'mousedown .item-pin,.item-pinned': 'handleClickPin',
                'keydown .item-pin': 'handlePinKeyDown',
            },

            /**
             * Opens articles url in new tab
             * @method handleItemDblClick
             * @triggered on double click on article
             */
            handleItemDblClick: function () {
                app.actions.execute('articles:oneFullArticle');
            },

            handleMouseDown(event) {
                if (event.button === 1) {
                    const linkElement = event.target.closest('a');
                    if (typeof browser !== 'undefined') {
                        this.prefetcher.href = linkElement.href;
                    }
                }
            },

            /**
             * Selects article
             * @method handleClick
             * @triggered on click on article
             * @param event {MouseEvent}
             */
            handleClick: function (event) {
                this.handleSelectableMouseDown(event);
            },

            /**
             * Changes pin state
             * @method handleClickPin
             * @triggered on click on pin button
             * @param event {MouseEvent}
             */
            handleClickPin: function (event) {
                event.currentTarget.parentNode.view.handleClickPin(event);
            },

            /**
             * Enter/Space on the focused pin does what a click does, so the
             * button role is not a lie for keyboard users.
             */
            handlePinKeyDown: function (event) {
                if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") {
                    return;
                }
                event.preventDefault();
                this.handleClickPin(event);
            },

            /**
             * Calls necessary select methods
             * @method handleMouseUp
             * @triggered on mouse up on article
             * @param event {MouseEvent}
             */
            handleMouseUp: function (event) {
                event.currentTarget.view.handleMouseUp(event);
                this.handleSelectableMouseUp(event);
            },

            /**
             * Called when new instance is created
             * @method initialize
             */
            initialize: function () {
                // Rows are role="option"; the container has to say it is a listbox.
                this.el.setAttribute("role", "listbox");
                this.el.setAttribute("aria-multiselectable", "true");
                this.el.setAttribute("aria-label", "Articles");
                if (typeof browser !== 'undefined') {
                    this.prefetcher = document.createElement('link');
                    this.prefetcher.rel = 'preload';
                    this.prefetcher.setAttribute('as', 'fetch');
                    this.prefetcher.setAttribute('crossorigin', 'crossorigin');
                    document.head.appendChild(this.prefetcher);
                }


                // Backbone calls listeners with (collection, options): pass only
                // the collection so `multiple` is not an options object. Kept on
                // the instance so handleClearEvents can unsubscribe.
                this.onItemsReset = function (collection) {
                    // Backbone passes the collection; renderBlock indexes items[i],
                    // so hand it the models array.
                    this.addItems(collection.models || collection);
                }.bind(this);
                bg.items.on('reset', this.onItemsReset, this);
                bg.items.on('add', this.addItem, this);
                bg.items.on('sort', this.handleSort, this);
                bg.items.on('search', this.handleSearch, this);
                bg.sources.on('destroy', this.handleSourcesDestroy, this);
                bg.sources.on('clear-events', this.handleClearEvents, this);
                bg.settings.on('change', this.onSettingsChange, this);

                groups.on('add', this.addGroup, this);

                this.on('attach', this.handleAttached, this);
                this.on('pick', this.handlePick, this);
            },

            onSettingsChange: function(){
                this.unreadOnly = bg.getBoolean('defaultToUnreadOnly');
                this.handleNewSelected(this.currentData);
            },

            /**
             * Sends msg to show selected article
             * @method handlePick
             * @triggered when one article is selected
             * @param view {views/ItemView}
             */
            handlePick: function (view) {
                if (!view.model.collection || view.el.parentNode !== this.el ||
                    !this.selectedItems.includes(view) || !view.el.classList.contains('last-selected')) {
                    // This shouldn't usually happen
                    // It might happen when source is deleted and created in the same tick
                    return;
                }
                this.pickedModel = view.model;
                app.trigger('select:' + this.el.id, {action: 'new-select', value: view.model.id});

                if (view.model.get('unread') && bg.getBoolean('readOnVisit')) {
                    view.model.save({
                        visited: true,
                        unread: false
                    });
                } else if (!view.model.get('visited')) {
                    view.model.save('visited', true);
                }
            },

            /**
             * Sets comm event listeners
             * @method handleAttached
             * @triggered when article list is attached to DOM
             */
            handleAttached: function () {
                app.on('select:feed-list', function (data) {
                    this.el.scrollTop = 0;
                    this.unreadOnly = bg.getBoolean('defaultToUnreadOnly');

                    if (data.action === 'new-select') {
                        this.handleNewSelected(data);
                    }
                }, this);

                app.on('give-me-next', function () {
                    if (this.selectedItems[0] && this.selectedItems[0].model.get('unread') === true) {
                        this.selectedItems[0].model.save({unread: false});
                    }
                    this.selectNextSelectable({selectUnread: true});
                    app.actions.execute('content:focus');
                }, this);

                if (bg.sourceToFocus) {
                    setTimeout(function () {
                        app.trigger('focus-feed', bg.sourceToFocus);
                        bg.sourceToFocus = null;
                    }, 0);
                    return;
                }
                if (bg.getBoolean('selectAllFeeds') && bg.getBoolean('showAllFeeds')) {
                    this.loadAllFeeds();
                }
            },

            /**
             * Loads all untrashed feeds
             * @method loadAllFeeds
             * @chainable
             */
            loadAllFeeds: function () {
                setTimeout(() => {
                    const unread = bg.items.where({trashed: false, unread: true});

                    if (unread.length) {
                        this.addItems(unread);
                    } else {
                        this.addItems(bg.items.where({trashed: false}));
                    }
                    const event = new MouseEvent('mousedown', {
                        view: window,
                        bubbles: true,
                        cancelable: true
                    });

                    const cb = document.querySelector('.special');
                    cb.dispatchEvent(event);


                }, 0);

                return this;
            },

            /**
             * Renders unrendered articles in view by calling handleScroll
             * @method handleSearch
             * @triggered when new items arr added or when source is destroyed
             */
            handleSearch: function () {
                if (document.querySelector('input[type="search"]').value.trim() !== '') {
                    app.actions.execute('articles:search');
                }
            },


            /**
             * Unbinds all listeners to bg process
             * @method handleClearEvents
             * @triggered when tab is closed/refreshed
             * @param id {Number} id of the closed tab
             */
            handleClearEvents: function (id) {
                if (window === null || id === tabID) {
                    bg.items.off('reset', this.onItemsReset);
                    bg.items.off('add', this.addItem, this);
                    bg.items.off('sort', this.handleSort, this);
                    bg.items.off('search', this.handleSearch, this);

                    bg.sources.off('destroy', this.handleSourcesDestroy, this);
                    bg.sources.off('clear-events', this.handleClearEvents, this);
                    bg.settings.off('change', this.onSettingsChange, this);
                }
            },


            /**
             * Clears searchbox and sorts the list
             * @method handleSort
             * @triggered when sort setting is changed
             */
            handleSort: function () {
                document.querySelector('input[type="search"]').value = '';
                this.handleNewSelected(this.currentData);
            },

            /**
             * Selects new item when the last selected is deleted
             * @method selectAfterDelete
             * @param view {views/ItemView}
             */
            selectAfterDelete: function (view) {
                const selector = '.' + this.itemClass + ':not([hidden]):not(.hidden)';
                let target = view.el.nextElementSibling;
                while (target && !target.matches(selector)) {
                    target = target.nextElementSibling;
                }
                if (!target) {
                    target = view.el.previousElementSibling;
                    while (target && !target.matches(selector)) {
                        target = target.previousElementSibling;
                    }
                }
                if (target && target.view) {
                    this.select(target.view, {currentIsRemoved: true});
                    target.focus();
                } else {
                    app.trigger('no-items:' + this.el.id);
                }
            },

            /**
             * Tests whether newly fetched item should be added to current list.
             * (If the item's feed is selected)
             * @method inCurrentData
             * @return Boolean
             * @param item {Item} bg.Item
             */
            inCurrentData: function (item) {
                const feeds = this.currentData.feeds;
                if (this.unreadOnly && !item.get('unread')) {
                    return false;
                }
                if (!item.query(this.currentData.filter || {trashed: false})) {
                    return false;
                }
                return !!this.currentData.name || feeds.includes(item.get('sourceID'));
            },

            /**
             * Adds new article item to the list
             * @method addItem
             * @param item {Item} bg.Item
             */
            addItem: function (item) {
                //Don't add newly fetched items to middle column, when they shouldn't be
                const pending = this.pendingSelection && this.pendingSelection.models.includes(item);
                if (!item.collection || item.get('deleted') ||
                    !item.query(this.currentData.filter || {trashed: false}) ||
                    (!this.inCurrentData(item) && !(pending && this.unreadOnly && !item.get('unread') &&
                        (!!this.currentData.name || this.currentData.feeds.includes(item.get('sourceID')))))) {
                    return false;
                }
                if (this.views.some((view) => view.model === item || (item.id !== undefined && item.id !== null && view.model.id === item.id))) {
                    return false;
                }

                // The first row that sorts below the newcomer is the anchor; the
                // newcomer goes BEFORE it. Group headers are deliberately not
                // anchors: their `date` is a Date in some branches and a number
                // in others, so the item comparator stringifies both and compares
                // text, never time — a header would land the row in a random
                // slot. A header for a new section is added right after, above
                // the row.
                let before = null;
                [...this.el.querySelectorAll('.' + this.itemClass)]
                    .some((row) => {
                        // Positive, not strictly 1: localeCompare is allowed to
                        // return any positive number, and a stricter check would
                        // miss the anchor and drop the row to the very bottom.
                        if (bg.items.comparator(row.view.model, item) > 0) {
                            before = row;
                            return true;
                        }
                        return false;
                    });

                const view = new ItemView({model: item}, this);
                const groupsOn = !bg.getBoolean('disableDateGroups') && bg.settings.get('sortBy') === 'date';
                let anchor = before;

                // A new section must start above the header of the section it
                // precedes, not between that header and its first article.
                // Without this, a week-old feed that suddenly gets a fresh item
                // ends up with TODAY between LAST WEEK's header and its rows.
                if (groupsOn && before) {
                    const group = Group.getGroup(item.get('date'));
                    if (!groups.get(group.groupKey)) {
                        const previous = before.previousElementSibling;
                        if (previous && previous.classList.contains('date-group')) {
                            anchor = previous;
                        }
                    }
                }

                if (!anchor) {
                    view.render();
                    this.views.push(view);
                    this.el.insertAdjacentElement('beforeend', view.el);
                    // Nothing to restore (first load, or a rebuild with no
                    // selection to keep): pick the first row immediately so the
                    // reading pane never sits empty while the rest renders.
                    // While a selection is being restored, stay out of the way.
                    if (!this.pendingSelection && this.selectedItems.length === 0 && bg.getBoolean('selectFirstArticle')) {
                        this.select(view);
                    }
                } else {
                    anchor.insertAdjacentElement('beforebegin', view.render().el);
                    // Keep this.views in the same order as the DOM: without the
                    // guard, a missing anchor (splice(-1)) put the row second to
                    // last and the finalize step auto-selected the wrong row.
                    const index = this.views.indexOf(before.view);
                    if (index < 0) {
                        this.views.push(view);
                    } else {
                        this.views.splice(index, 0, view);
                    }
                }

                if (groupsOn) {
                    const group = Group.getGroup(item.get('date'));
                    if (!groups.get(group.groupKey)) {
                        groups.add(new Group(group), {before: view.el});
                    }
                }
            },

            /**
             * Adds new date group to the list
             * @method addGroup
             * @param model {models/Group} group create by groups.create
             * @param col {collections/Groups}
             * @param opt {Object} options { before: insertBeforeItem }
             */
            addGroup: function (model, col, opt) {
                const before = opt.before;
                const view = new GroupView({model: model}, groups);
                before.insertAdjacentElement('beforebegin', view.render().el);
            },


            /**
             * Removes everything from lists and adds new collection of articles
             * @method setItemHeight
             * @param items {Backbone.Collection} bg.Items
             * @param multiple
             */
            addItems: function (items, multiple = false, preserveSelection = false) {
                const renderId = ++this.currentRenderId;
                const previousSelection = preserveSelection && (this.pendingSelection || {
                    models: this.selectedItems.map((view) => view.model),
                    pivot: this.selectPivot && this.selectPivot.model,
                    last: (this.el.querySelector('.last-selected') || {}).view
                });
                if (previousSelection && previousSelection.last && previousSelection.last.model) {
                    previousSelection.last = previousSelection.last.model;
                }
                this.pendingSelection = previousSelection && previousSelection.models.length ? previousSelection : null;
                groups.reset();
                /**
                 * Select removal
                 */
                this.selectedItems = [];
                while (this.el.firstChild) {
                    this.el.removeChild(this.el.firstChild);
                }
                this.views.forEach((view) => view.clearEvents());
                this.views = [];

                this.selectPivot = null;

                const length = items.length;
                if (length === 0) {
                    this.pendingSelection = null;
                    this.pickedModel = null;
                    // Empty list: tell the reading pane as well, otherwise it
                    // keeps showing the article of the feed we just left.
                    app.trigger("no-items:" + this.el.id);
                    return;
                }
                const that = this;

                const renderBlock = (renderId, startingPoint = 0) => {
                    if (that.currentRenderId !== renderId) {
                        return;
                    }

                    let internalCounter = 0;
                    while (internalCounter !== 100 && startingPoint + internalCounter !== length) {
                        const item = items[startingPoint + internalCounter];
                        if (!item) {
                            // A hole must not stall the block: skip it and keep
                            // counting so the render still completes.
                            internalCounter++;
                            continue;
                        }
                        item.multiple = multiple;
                        that.addItem(item, true);
                        internalCounter++;
                    }
                    if (startingPoint + internalCounter === length) {
                        // Restore is idempotent: rows may already be marked while
                        // the blocks were streaming in, so rebuild the list from
                        // the surviving views instead of trusting the count.
                        if (that.pendingSelection && that.pickedModel &&
                            that.selectedItems.some((view) => view.model === that.pickedModel)) {
                            // The user picked a row while the blocks were still
                            // streaming. That choice wins over the snapshot,
                            // otherwise the reader would be dragged back.
                            that.pendingSelection = null;
                        }
                        if (that.pendingSelection) {
                            const pending = that.pendingSelection;
                            that.selectedItems = that.views.filter((view) => pending.models.includes(view.model));
                            that.selectedItems.forEach((view) => {
                                view.el.classList.add('selected');
                                if (view.el.getAttribute('role') === 'option') {
                                    view.el.setAttribute('aria-selected', 'true');
                                }
                            });
                            that.views.forEach((view) => view.el.classList.remove('last-selected'));
                            // The pane keeps whatever it was showing. Prefer that
                            // article as the anchor: after "select all" or a
                            // shift-range the last row is not what is being read,
                            // and moving `last-selected` there without a pick
                            // would desync the list from the pane.
                            const shown = that.pickedModel
                                ? that.selectedItems.find((view) => view.model === that.pickedModel)
                                : null;
                            const last = shown ||
                                that.selectedItems.find((view) => view.model === pending.last) ||
                                that.selectedItems[0];
                            if (last) {
                                last.el.classList.add('last-selected');
                                that.selectPivot = that.selectedItems.find((view) => view.model === pending.pivot) || last;
                                if (last.model !== that.pickedModel) {
                                    that.trigger('pick', last, {});
                                }
                            }
                        }
                        that.pendingSelection = null;
                        if (!that.selectedItems.length) {
                            if (that.views.length && bg.getBoolean('selectFirstArticle')) {
                                that.select(that.views[0]);
                            } else {
                                that.pickedModel = null;
                                app.trigger('no-items:' + that.el.id);
                            }
                        }
                        if (document.querySelector('input[type="search"]').value !== '') {
                            app.actions.execute('articles:search');
                        }
                        return;
                    }
                    window.requestIdleCallback(renderBlock.bind(this, renderId, startingPoint + internalCounter));
                };
                window.requestIdleCallback(renderBlock.bind(this, renderId, 0));
            },

            /**
             * Called every time when new feed is selected and before it is rendered
             * @method clearOnSelect
             */
            clearOnSelect: function () {
                // if prev selected was trash, hide undelete buttons
                if (this.currentData.name === 'trash') {
                    app.articles.toolbar.showItems('articles:update');
                    app.articles.toolbar.hideItems('articles:undelete');
                    document.querySelector('#context-undelete').hidden = true;
                }

                this.currentData = {
                    feeds: [],
                    name: 'all-feeds',
                    filter: {trashed: false},
                    unreadOnly: false
                };

            },

            /**
             * Called every time when new feed is selected. Gets the right data from store.
             * @method handleNewSelected
             * @param data {Object} data object received from feed list
             */
            handleNewSelected: function (data) {
                const selectionKey = JSON.stringify({
                    feeds: (data.feeds || []).slice().sort(),
                    name: data.name || null,
                    filter: data.filter ? Object.keys(data.filter).sort().map((key) => [key, data.filter[key]]) : null,
                    unreadOnly: !!this.unreadOnly,
                    multiple: !!data.multiple
                });
                const currentKey = JSON.stringify({
                    feeds: (this.currentData.feeds || []).slice().sort(),
                    name: this.currentData.name || null,
                    filter: this.currentData.filter ? Object.keys(this.currentData.filter).sort().map((key) => [key, this.currentData.filter[key]]) : null,
                    unreadOnly: !!this.unreadOnly,
                    multiple: !!this.currentData.multiple
                });
                const preserveSelection = (this.selectionKey || currentKey) === selectionKey;
                this.selectionKey = selectionKey;
                this.clearOnSelect();
                this.currentData = data;

                const searchIn = data.filter ? bg.items.where(data.filter) : bg.items.where({trashed: false});

                // if newly selected is trash
                if (this.currentData.name === 'trash') {
                    app.articles.toolbar.hideItems('articles:update').showItems('articles:undelete');
                    document.querySelector('#context-undelete').hidden = false;
                }
                const items = searchIn.filter((item) => {
                    if (!item.get('unread') && this.unreadOnly) {
                        const selected = this.pendingSelection ? this.pendingSelection.models : this.selectedItems.map((view) => view.model);
                        if (!preserveSelection || !selected.includes(item)) {
                            return false;
                        }
                    }
                    return data.name || data.feeds.includes(item.get('sourceID'));
                }, this);
                this.addItems(items, data.multiple, preserveSelection);
            },


            /**
             * If current feed is removed, select all feeds
             * @triggered when any source is destroyed
             * @method handleSourcesDestroy
             * @param source {Source} Destroyed source
             */
            handleSourcesDestroy: function (source) {
                const data = this.currentData;
                const index = data.feeds.indexOf(source.id);

                if (index >= 0) {
                    data.feeds.splice(index, 1);
                }

                if (!data.feeds.length && !data.filter) {
                    this.clearOnSelect();

                    if (document.querySelector('.articles-list-item')) {
                        this.once('items-destroyed', () => {
                            this.loadAllFeeds();
                        }, this);
                    } else {
                        this.loadAllFeeds();
                    }
                }

            },

            /**
             * Moves item from trash back to its original source
             * @method undeleteItem
             * @param view {views/ItemView} Undeleted article view
             */
            undeleteItem: function (view) {
                view.model.save({
                    'trashed': false
                });
                this.destroyItem(view);
            },

            /**
             * Moves item to trash
             * @method removeItem
             * @param view {views/ItemView} Removed article view
             */
            removeItem: function (view) {
                const askRmPinned = bg.settings.get('askRmPinned');
                if (view.model.get('pinned') && askRmPinned === 'all') {
                    const confirmation = confirm(Locale.PIN_QUESTION_A + view.model.escape('title') + Locale.PIN_QUESTION_B);
                    if (!confirmation) {
                        return;
                    }
                }
                view.model.trash();
                this.destroyItem(view);
                this.trigger('items-destroyed');
            },

            /**
             * Removes item from both source and trash leaving only info it has been already fetched and deleted
             * @method removeItemCompletely
             * @param view {views/ItemView} Removed article view
             */
            removeItemCompletely: function (view) {
                const askRmPinned = bg.settings.get('askRmPinned');
                if (view.model.get('pinned') && askRmPinned && askRmPinned !== 'none') {
                    const confirmation = confirm(Locale.PIN_QUESTION_A + view.model.escape('title') + Locale.PIN_QUESTION_B);
                    if (!confirmation) {
                        return;
                    }
                }
                view.model.markAsDeleted();
            },

            /**
             * Calls undeleteItem/removeItem/removeItemCompletely in a batch for several items
             * @method destroyBatch
             * @param arr {Array} List of views
             * @param fn {Function} Function to be called on each view
             */
            destroyBatch: function (arr, fn) {
                for (let i = 0, j = arr.length; i < j; i++) {
                    fn.call(this, arr[i]);
                }
            },

            /**
             * List of views to be closed when nextFrame animation frame is called
             * @property nextFrame
             * @default null
             * @type Object
             */
            nextFrameStore: [],

            /**
             * RequestAnimationFrame return value for next destroy item call.
             * @property nextFrame
             * @default null
             * @type Object
             */
            nextFrame: null,

            /**
             * Removes article view (clearing events and all)
             * @method destroyItem
             * @param view {views/ItemView} Destroyed article view
             */
            destroyItem: function (view) {
                if (this.nextFrameStore.includes(view)) {
                    return;
                }
                this.nextFrameStore.push(view);
                if (!this.nextFrame) {
                    this.nextFrame = requestAnimationFrame(() => {
                        const pending = this.nextFrameStore;
                        this.nextFrame = null;
                        this.nextFrameStore = [];
                        const active = pending.filter((item) => item.el.parentNode === this.el);
                        const lastSelected = this.el.querySelector('.last-selected');
                        const selected = this.selectedItems.find((item) =>
                            active.includes(item) && (!lastSelected || item.el === lastSelected)
                        );
                        if (selected) {
                            active.forEach((item) => { item.el.hidden = true; });
                            const survivor = this.selectedItems.find((item) =>
                                item.el.parentNode === this.el && !item.el.hidden &&
                                !item.el.classList.contains('hidden') && !active.includes(item)
                            );
                            if (survivor) {
                                selected.el.classList.remove('last-selected');
                                survivor.el.classList.add('last-selected');
                                this.selectPivot = survivor;
                                setTimeout(() => {
                                    if (survivor.el.parentNode === this.el &&
                                        survivor.el.classList.contains('last-selected') &&
                                        this.selectedItems.includes(survivor)) {
                                        this.trigger('pick', survivor, {});
                                    }
                                }, 0);
                            } else {
                                this.selectAfterDelete(selected);
                            }
                        }
                        pending.forEach((item) => this.destroyItemFrame(item));
                    });
                }
            },

            /**
             * Called asynchronously from destroyItem. It does the real removing job.
             * @method destroyItemFrame
             * @param view {views/ItemView} Destroyed article view
             */
            destroyItemFrame: function (view) {
                // START: REMOVE DATE GROUP
                const prev = view.el.previousElementSibling;
                const next = view.el.nextElementSibling;
                if (prev && prev.classList.contains('date-group')) {
                    if (!next || next.classList.contains('date-group')) {
                        groups.remove(prev.view.model);
                    }
                }
                // END: REMOVE DATE GROUP

                view.clearEvents();
                view.remove();

                const selectedItemIndex = this.selectedItems.indexOf(view);
                if (selectedItemIndex >= 0) {
                    this.selectedItems.splice(selectedItemIndex, 1);
                }
                if (this.selectPivot === view) {
                    this.selectPivot = null;
                }
                const viewIndex = this.views.indexOf(view);
                if (viewIndex >= 0) {
                    this.views.splice(viewIndex, 1);
                }
            },

            /**
             * Toggles unread state of selected items (with onlyToRead option)
             * @method changeUnreadState
             * @param options {Object} Options { onlyToRead: bool }
             */
            changeUnreadState: function (options) {
                options = options || {};
                const unread = this.selectedItems.length && !options.onlyToRead ? !this.selectedItems[0].model.get('unread') : false;
                this.selectedItems.forEach(function (item) {
                    if (!options.onlyToRead || item.model.get('unread') === true) {
                        item.model.save({unread: unread, visited: true});
                    }
                }, this);
            }
        });

        ArticleListView = ArticleListView.extend(selectable);

        return new ArticleListView();
    });
