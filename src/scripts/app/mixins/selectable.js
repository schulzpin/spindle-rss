define(function () {

    /**
     * Rows are listbox options: the DOM class and the ARIA state have to move
     * together, or a screen reader announces a selection that is not there.
     */
    function setSelected(element, on) {
        if (!element) {
            return;
        }
        element.classList[on ? "add" : "remove"]("selected");
        if (element.getAttribute("role") === "option") {
            element.setAttribute("aria-selected", on ? "true" : "false");
        }
    }

    return {
        selectedItems: [],
        selectPivot: null,
        selectFlag: false,
        selectSibling: function (e, relation) {
            e = e || {};

            const sibling = relation === 'previous' ? 'previousElementSibling' : 'nextElementSibling';

            // Search hides rows with the `.hidden` class, not the attribute, and
            // the keyboard must not land on a row the user cannot see.
            const selector = (e.selectUnread ? '.unread' : '.' + this.itemClass) + ':not([hidden]):not(.hidden)';
            let siblingElement;
            let currentElement;
            if (e.selectUnread && this.selectPivot) {
                siblingElement = this.selectPivot.el[sibling];
            } else {
                currentElement = this.el.querySelector('.last-selected');
                currentElement && (siblingElement = currentElement[sibling]);
            }
            while (siblingElement && !siblingElement.matches(selector)) {
                siblingElement = siblingElement[sibling];
            }

            if (bg.settings.get('circularNavigation') && !e.ctrlKey && !e.shiftKey && !siblingElement) {
                siblingElement = this.el.querySelector(selector + ':nth-of-type(1)');
                if (e.currentIsRemoved && siblingElement && this.el.querySelector('.last-selected') === siblingElement) {
                    siblingElement = null;
                }
            }
            if (siblingElement && siblingElement.view) {
                this.select(siblingElement.view, e, true);
            } else if (e.currentIsRemoved) {
                app.trigger('no-items:' + this.el.id);
            }
            if (siblingElement) {
                siblingElement.focus();
            }
        },
        selectNextSelectable: function (e) {
            this.selectSibling(e, 'next');
        },
        selectPrev: function (e) {
            this.selectSibling(e, 'previous');
        },
        select: function (view, e = {}, forceSelect = false) {
            // A pivot hidden by the search filter must not anchor a shift range:
            // it would be selected and hit by batch actions while invisible.
            const pivotHidden =
                !!this.selectPivot &&
                !!this.selectPivot.el &&
                (this.selectPivot.el.hidden ||
                    this.selectPivot.el.classList.contains('hidden') ||
                    !this.selectPivot.el.isConnected);
            if ((!e.shiftKey && !e.ctrlKey) || (e.shiftKey && (!this.selectPivot || pivotHidden))) {
                this.selectedItems = [];
                this.selectPivot = view;
                const selectedItems = this.el.querySelectorAll('.selected');
                Array.from(selectedItems).forEach((element) => {
                    setSelected(element, false);
                });

                if (!window || !window.frames) {
                    console.warn('Event duplication bug! Clearing events now...');
                    // -1 matched no handler (handlers check `id === tabID`);
                    // pass this page's own id so the stale listeners go away.
                    if (window && window.tabID) {
                        bg.sources.trigger('clear-events', window.tabID);
                    }
                    return;
                }

                setTimeout(() => {
                    // A feed change can detach the view before the pick runs.
                    if (view.el.parentNode !== this.el || (e.currentIsRemoved &&
                        (!view.el.classList.contains('last-selected') || !this.selectedItems.includes(view)))) {
                        return;
                    }
                    this.trigger('pick', view, e);
                }, 0);

            } else if (e.shiftKey && this.selectPivot && !pivotHidden) {
                const selectedItems = this.el.querySelectorAll('.selected');
                Array.from(selectedItems).forEach((element) => {
                    setSelected(element, false);
                });
                this.selectedItems = [this.selectPivot];
                setSelected(this.selectedItems[0].el, true);

                if (this.selectedItems[0] !== view) {
                    const element = this.selectedItems[0].el;
                    const currentIndex = [...element.parentNode.children].indexOf(element);
                    const viewElement = view.el;
                    const viewIndex = [...viewElement.parentNode.children].indexOf(viewElement);
                    const siblings = [];
                    if (currentIndex < viewIndex) {
                        let sibling = element.nextElementSibling;
                        while (sibling) {
                            // Rows hidden by search must not enter the range:
                            // batch delete/pin would act on invisible articles.
                            if (
                                sibling.classList.contains('date-group') ||
                                sibling.hidden ||
                                sibling.classList.contains('hidden')
                            ) {
                                sibling = sibling.nextElementSibling;
                                continue;
                            }
                            if (sibling === viewElement) {
                                break;
                            }
                            siblings.push(sibling);
                            sibling = sibling.nextElementSibling;
                        }
                    } else {
                        let sibling = viewElement.nextElementSibling;
                        while (sibling) {
                            if (
                                sibling.classList.contains('date-group') ||
                                sibling.hidden ||
                                sibling.classList.contains('hidden')
                            ) {
                                sibling = sibling.nextElementSibling;
                                continue;
                            }
                            if (sibling === element) {
                                break;
                            }
                            siblings.push(sibling);
                            sibling = sibling.nextElementSibling;
                        }
                    }
                    siblings.forEach((element) => {
                        setSelected(element, true);
                        this.selectedItems.push(element.view);
                    });

                }

                if (forceSelect === true) {
                    setTimeout(function () {
                        if (view.el.parentNode !== this.el) {
                            return;
                        }
                        this.trigger('pick', view, e);
                    }.bind(this), 0);
                }

            } else if (e.ctrlKey && view.el.classList.contains('selected')) {
                setSelected(view.el, false);
                view.el.classList.remove('last-selected');
                this.selectPivot = null;
                this.selectedItems.splice(this.selectedItems.indexOf(view), 1);
                return;
            } else if (e.ctrlKey) {
                this.selectPivot = view;
            }

            const lastSelected = this.el.querySelector('.last-selected');
            if (lastSelected) {
                lastSelected.classList.remove('last-selected');
            }
            if (!this.selectedItems[0] || this.selectedItems[0] !== view) {
                this.selectedItems.push(view);
                setSelected(view.el, true);
            }
            view.el.classList.add('last-selected');
        },
        handleSelectableMouseDown: function (event) {
            if (event.which === 2) {
                return true;
            }
            event.preventDefault();
            const item = event.currentTarget.view;
            if (this.selectedItems.length > 1 && item.el.classList.contains('selected') && !event.ctrlKey && !event.shiftKey) {
                this.selectFlag = true;
                return false;
            }
            this.select(item, event);
            return false;
        },
        handleSelectableMouseUp: function (event) {
            const item = event.currentTarget.view;
            if (event.which === 1 && this.selectedItems.length > 1 && this.selectFlag) {
                this.select(item, event);
                this.selectFlag = false;
            }
        }
    };
});
