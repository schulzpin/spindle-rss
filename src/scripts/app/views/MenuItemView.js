define(['backbone', 'modules/icons'], function (BB, icons) {
    return BB.View.extend({
        tagName: 'div',
        className: 'context-menu-item',
        contextMenu: null,
        events: {
            'click': 'handleClick'
        },
        initialize: function () {
            if (this.model.id) {
                this.el.id = this.model.id;
            }
        },
        render: function () {
            while (this.el.firstChild) {
                this.el.removeChild(this.el.firstChild);
            }

            const fragment = document.createRange().createContextualFragment('<span class="context-menu-icon"></span>');
            const iconEl = fragment.querySelector('.context-menu-icon');
            const iconName = this.model.get('icon');
            const vector = iconName ? icons.match(iconName) : null;
            if (vector) {
                iconEl.style.setProperty('--icon', 'url("' + vector + '")');
                iconEl.classList.add('vector-icon');
            } else if (iconName) {
                // Unknown icon: keep the upstream PNG rather than showing nothing.
                const img = document.createElement('img');
                img.className = 'context-menu-icon';
                img.src = '/images/' + iconName;
                iconEl.replaceWith(img);
            }
            this.el.appendChild(fragment);
            this.el.appendChild(document.createTextNode(this.model.get('title')));
            return this;
        },
        handleClick: function (e) {
            const action = this.model.get('action');
            if (action && typeof action === 'function') {
                action(e, app.feeds.feedList);
            }
            this.contextMenu.hide();
        }
    });
});