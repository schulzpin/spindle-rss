define(['backbone', 'modules/icons'], function (BB, icons) {
    return BB.View.extend({
        tagName: 'div',
        className: 'button',
        initialize: function () {
            const updateButtonState = () => {
                this.el.classList.remove('active');
                if (action.get('state')) {
                    if (bg.getBoolean(action.get('state'))) {
                        this.el.classList.add('active');
                    }
                }
            };

            const action = app.actions.get(this.model.get('actionName'));
            if (action.get('icon')) {
                // A vector icon is drawn as a mask so it takes its colour from
                // the theme; unknown names keep the upstream PNG.
                const vector = icons.match(action.get('icon'));
                if (vector) {
                    this.el.style.setProperty('--icon', 'url("' + vector + '")');
                    this.el.classList.add('vector');
                } else {
                    this.el.style.background = 'url("/images/' + action.get('icon') + '") no-repeat center center';
                }
            }
            if (action.get('glyph')) {
                this.el.textContent = action.get('glyph');
            }


            this.el.dataset.action = this.model.get('actionName');
            this.el.title = action.get('title');
            updateButtonState();
            this.el.view = this;

            bg.settings.on("change", updateButtonState, this);
        }
    });
});
