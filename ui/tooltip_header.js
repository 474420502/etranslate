// ui/tooltip_header.js - 头部区域构建
(function () {
    class TooltipHeader {
        constructor({ onClose } = {}) {
            this._onClose = typeof onClose === 'function' ? onClose : null;
            this._header = document.createElement('div');
            this._header.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:2px; padding:2px 3px; background:rgba(0,0,0,0.18); flex-shrink:0; cursor:grab;';

            this._titleWrap = document.createElement('div');
            this._titleWrap.style.cssText = 'display:flex; align-items:center; gap:2px; font-weight:480; letter-spacing:0.4px;';

            this._icon = document.createElement('span');
            this._icon.textContent = '译';
            this._icon.style.cssText = 'display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:6px; background:rgba(76,143,255,0.28); color:#dbe8ff; font-size:13px; font-weight:600;';

            this._title = document.createElement('span');
            this._title.textContent = '划词翻译';
            this._title.style.cssText = 'font-size:13px;display:flex;gap:4px; align-items:center;';

            this._titleWrap.appendChild(this._icon);
            this._titleWrap.appendChild(this._title);

            this._closeBtn = document.createElement('button');
            this._closeBtn.type = 'button';
            this._closeBtn.textContent = '×';
            this._closeBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;color:rgba(255,255,255,0.72);font-size:20px;width:32px;height:32px;border-radius:8px;cursor:pointer;transition:background 0.18s ease,color 0.18s ease;line-height:1;padding:0;';

            this._header.appendChild(this._titleWrap);
            this._header.appendChild(this._closeBtn);

            this._bindEvents();
        }

        _bindEvents() {
            this._enterHandler = () => {
                this._closeBtn.style.background = 'rgba(255,255,255,0.12)';
                this._closeBtn.style.color = '#fff';
            };
            this._leaveHandler = () => {
                this._closeBtn.style.background = 'transparent';
                this._closeBtn.style.color = 'rgba(255,255,255,0.72)';
            };
            this._clickHandler = (ev) => {
                ev.stopPropagation();
                if (this._onClose) {
                    this._onClose(ev);
                }
            };

            this._closeBtn.addEventListener('mouseenter', this._enterHandler);
            this._closeBtn.addEventListener('mouseleave', this._leaveHandler);
            this._closeBtn.addEventListener('click', this._clickHandler);
        }

        get element() {
            return this._header;
        }

        get closeButton() {
            return this._closeBtn;
        }

        destroy() {
            this._closeBtn.removeEventListener('mouseenter', this._enterHandler);
            this._closeBtn.removeEventListener('mouseleave', this._leaveHandler);
            this._closeBtn.removeEventListener('click', this._clickHandler);
            this._onClose = null;
        }
    }

    window.etr_tooltip_parts = window.etr_tooltip_parts || {};
    window.etr_tooltip_parts.TooltipHeader = TooltipHeader;
})();
