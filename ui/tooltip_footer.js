// ui/tooltip_footer.js - 底部状态与自动翻译
(function () {
    class TooltipFooter {
        constructor({ isAutoTranslateEnabled = false } = {}) {
            this._footer = document.createElement('div');
            this._footer.className = 'etr-footer';
            this._footer.style.cssText = 'display:flex; align-items:center; gap:6px; padding:4px 6px; background:rgba(0,0,0,0.16); flex-shrink:0; border-top:1px solid rgba(255,255,255,0.04);';

            this._statusSpan = document.createElement('span');
            this._statusSpan.style.cssText = 'flex:1 1 auto; color:#aeb7c6;';

            this._autoLabel = document.createElement('label');
            this._autoLabel.style.cssText = 'display:flex; align-items:center; gap:4px; color:#d8dbe4; cursor:pointer; user-select:none; font-size:13px;';

            this._autoCheckbox = document.createElement('input');
            this._autoCheckbox.type = 'checkbox';
            this._autoCheckbox.checked = !!isAutoTranslateEnabled;

            this._autoLabelText = document.createElement('span');
            this._autoLabelText.textContent = '自动翻译';
            this._autoLabelText.style.cssText = 'font-size:13px;display:flex; gap:4px; align-items:center;';

            this._autoLabel.appendChild(this._autoCheckbox);
            this._autoLabel.appendChild(this._autoLabelText);

            this._footer.appendChild(this._statusSpan);
            this._footer.appendChild(this._autoLabel);
        }

        get element() {
            return this._footer;
        }

        get checkbox() {
            return this._autoCheckbox;
        }

        get statusSpan() {
            return this._statusSpan;
        }

        setStatus({ text = '', color = '#aeb7c6', timeout = 0 } = {}) {
            this._statusSpan.textContent = text;
            this._statusSpan.style.color = color;
            if (this._resetTimer) {
                clearTimeout(this._resetTimer);
                this._resetTimer = null;
            }
            if (timeout > 0) {
                this._resetTimer = setTimeout(() => {
                    this._statusSpan.textContent = '';
                    this._statusSpan.style.color = '#aeb7c6';
                    this._resetTimer = null;
                }, timeout);
            }
        }

        destroy() {
            if (this._resetTimer) {
                clearTimeout(this._resetTimer);
                this._resetTimer = null;
            }
        }
    }

    window.etr_tooltip_parts = window.etr_tooltip_parts || {};
    window.etr_tooltip_parts.TooltipFooter = TooltipFooter;
})();
