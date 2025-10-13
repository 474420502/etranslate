// ui/tooltip_right.js - 右侧结果区域
(function () {
    class TooltipRightPane {
        constructor({ onToggleCollapse } = {}) {
            this._onToggleCollapse = typeof onToggleCollapse === 'function' ? onToggleCollapse : null;
            this._isCollapsed = false;

            this._rightPane = document.createElement('div');
            // Use compact padding that matches left pane tab bar so edges align
            this._rightPane.style.cssText = 'flex:1 1 auto; display:flex; flex-direction:column; min-width:0; padding:2px 8px 12px;';

            this._infoRow = document.createElement('div');
            this._infoRow.className = 'etr-info-row etr-inline-bar';
            // inline bar shares styling with left pane tab bar via shared class, keeping underline aligned

            this._collapseBtn = document.createElement('button');
            this._collapseBtn.type = 'button';
            this._collapseBtn.className = 'etr-collapse-btn';
            this._collapseBtn.title = '折叠/展开 左侧面板';
            this._collapseBtn.setAttribute('aria-label', '切换左侧面板折叠');
            this._collapseBtn.setAttribute('aria-pressed', 'false');
            this._collapseBtn.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M9 18l6-6-6-6" />
                </svg>`;

            this._infoText = document.createElement('span');
            this._infoText.className = 'etr-info-text';
            this._infoText.textContent = '';

            this._retryHandler = null;
            this._retryBtn = document.createElement('button');
            this._retryBtn.type = 'button';
            this._retryBtn.className = 'etr-retry-btn';
            this._retryBtn.textContent = '重新翻译';
            this._retryBtn.disabled = true;
            this._onRetryClick = (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (this._retryHandler) {
                    try { this._retryHandler(ev); } catch (err) { console.warn('重新翻译触发失败:', err); }
                }
            };
            this._retryBtn.addEventListener('click', this._onRetryClick);

            this._resultBlock = document.createElement('div');
            this._resultBlock.className = 'etr-result';
            // content padding matches left pane content so text blocks line up
            this._resultBlock.style.cssText = 'flex:1 1 auto; overflow-y:auto; font-size:15px; line-height:1.74; white-space:pre-wrap; word-break:break-word; color:#f7f8fc; padding:8px;';

            this._infoRow.appendChild(this._collapseBtn);
            this._infoRow.appendChild(this._infoText);

            // History selector inline in info row
            this._histLabel = document.createElement('span');
            this._histLabel.style.cssText = 'font-size:11px; color:rgba(240,240,240,0.72); white-space:nowrap;';
            this._histLabel.textContent = '历史:';
            this._historySelect = document.createElement('select');
            this._historySelect.style.cssText = 'flex:0 0 auto; max-width:48%; font-size:12px; padding:2px 6px; background:rgba(0,0,0,0.12); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px;';
            // start hidden until we have history
            this._histLabel.style.display = 'none';
            this._historySelect.style.display = 'none';

            this._infoRow.appendChild(this._histLabel);
            this._infoRow.appendChild(this._historySelect);
            this._infoRow.appendChild(this._retryBtn);

            this._rightPane.appendChild(this._infoRow);
            this._rightPane.appendChild(this._resultBlock);

            this._bindEvents();
        }

        _bindEvents() {

            this._onClick = (ev) => {
                ev.stopPropagation();
                this.toggle();
            };
            this._collapseBtn.addEventListener('click', this._onClick);
        }

        _updateIcon() {
            const path = this._collapseBtn.querySelector('path');
            if (path) {
                path.setAttribute('d', this._isCollapsed ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6');
            }
            this._collapseBtn.setAttribute('aria-pressed', this._isCollapsed ? 'true' : 'false');
        }

        toggle(forceState) {
            const next = typeof forceState === 'boolean' ? forceState : !this._isCollapsed;
            if (this._isCollapsed === next) {
                if (typeof forceState !== 'boolean' && this._onToggleCollapse) {
                    this._onToggleCollapse(next);
                }
                return;
            }
            this._isCollapsed = next;
            this._updateIcon();
            if (this._onToggleCollapse) {
                this._onToggleCollapse(this._isCollapsed);
            }
        }

        setCollapsed(collapsed) {
            if (this._isCollapsed !== !!collapsed) {
                this._isCollapsed = !!collapsed;
            }
            this._updateIcon();
        }

        get element() {
            return this._rightPane;
        }

        get infoRow() {
            return this._infoRow;
        }

        get infoText() {
            return this._infoText;
        }

        get resultBlock() {
            return this._resultBlock;
        }

        get historySelect() {
            return this._historySelect;
        }

        setHistory(items) {
            try {
                const list = Array.isArray(items) ? items : [];
                // Clear
                while (this._historySelect.firstChild) this._historySelect.removeChild(this._historySelect.firstChild);
                if (list.length === 0) {
                    const opt = document.createElement('option');
                    opt.value = '-1';
                    opt.textContent = '无';
                    this._historySelect.appendChild(opt);
                    this._histLabel.style.display = 'none';
                    this._historySelect.style.display = 'none';
                    return;
                }
                this._histLabel.style.display = '';
                this._historySelect.style.display = '';
                list.forEach((it, idx) => {
                    const opt = document.createElement('option');
                    opt.value = String(idx);
                    const date = it && it.time ? new Date(it.time) : null;
                    const label = (date ? date.toLocaleTimeString() : `#${idx + 1}`) + ' · ' + (it.selectedText ? String(it.selectedText).slice(0, 20) : '');
                    opt.textContent = label;
                    this._historySelect.appendChild(opt);
                });
                this._historySelect.value = '0';
            } catch (e) { /* ignore */ }
        }

        get collapseButton() {
            return this._collapseBtn;
        }

        get retryButton() {
            return this._retryBtn;
        }

        setRetryHandler(handler) {
            this._retryHandler = typeof handler === 'function' ? handler : null;
            if (this._retryBtn) {
                this._retryBtn.disabled = !this._retryHandler;
            }
        }

        destroy() {
            this._collapseBtn.removeEventListener('pointerdown', this._onPointerDown);
            this._collapseBtn.removeEventListener('click', this._onClick);
            this._collapseBtn.removeEventListener('keydown', this._onKeydown);
            if (this._retryBtn && this._onRetryClick) {
                this._retryBtn.removeEventListener('click', this._onRetryClick);
            }
            this._retryHandler = null;
            this._onToggleCollapse = null;
        }
    }

    window.etr_tooltip_parts = window.etr_tooltip_parts || {};
    window.etr_tooltip_parts.TooltipRightPane = TooltipRightPane;
})();
