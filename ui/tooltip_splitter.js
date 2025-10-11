// ui/tooltip_splitter.js - 分隔条与折叠按钮
(function () {
    class TooltipSplitter {
        constructor({
            panelElement,
            leftPane,
            minWidth = 220,
            minRightGap = 260,
            onWidthCommit,
            onToggleRequest
        } = {}) {
            this._panelElement = panelElement || null;
            this._leftPane = leftPane || null;
            this._minWidth = Math.max(160, minWidth || 220);
            this._minRightGap = Math.max(240, minRightGap || 260);
            this._callbacks = {
                onWidthCommit: typeof onWidthCommit === 'function' ? onWidthCommit : null,
                onToggleRequest: typeof onToggleRequest === 'function' ? onToggleRequest : null
            };

            this._collapsed = false;
            this._dragState = null;

            this._splitter = document.createElement('div');
            this._splitter.className = 'etr-splitter';
            this._splitter.style.cssText = 'flex:0 0 4px; cursor:col-resize; background:linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02)); display:flex; align-items:center; justify-content:center; position:relative;';

            this._toggleBtn = document.createElement('button');
            this._toggleBtn.type = 'button';
            this._toggleBtn.className = 'etr-collapse-btn';
            this._toggleBtn.title = '折叠/展开 左侧面板';
            this._toggleBtn.setAttribute('aria-label', '切换左侧面板折叠');
            this._toggleBtn.setAttribute('aria-pressed', 'false');
            // standard toggle: 8x8 visual dot; keep it inert so clicks pass to splitter
            this._toggleBtn.style.cssText = 'width:12px;height:12px;display:flex;align-items:center;justify-content:center;border-radius:8px;border:none;background:rgba(255,255,255,0.03);color:#fff;cursor:default;opacity:0;transition:opacity 140ms ease, background 120ms ease; padding:0; pointer-events:none; margin:0 2px; z-index:1;';
            this._toggleBtn.innerHTML = `
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M9 18l6-6-6-6" />
                </svg>`;

            this._splitter.appendChild(this._toggleBtn);

            this._bindEvents();
        }

        _bindEvents() {
            this._pointerDownHandler = (ev) => {
                // allow dragging even when clicking over the visual toggle button (button is inert)
                if (this._collapsed) {
                    return;
                }
                ev.preventDefault();
                const startWidth = this._leftPane ? this._leftPane.getCurrentWidth() : 0;
                this._dragState = {
                    startX: ev.clientX,
                    startWidth: startWidth
                };
                document.addEventListener('pointermove', this._pointerMoveHandler, true);
                document.addEventListener('pointerup', this._pointerUpHandler, true);
            };
            this._pointerMoveHandler = (ev) => {
                if (!this._dragState) return;
                const delta = ev.clientX - this._dragState.startX;
                let newWidth = this._dragState.startWidth + delta;
                if (newWidth < this._minWidth) newWidth = this._minWidth;
                if (this._panelElement) {
                    try {
                        const containerWidth = this._panelElement.getBoundingClientRect().width;
                        const maxWidth = containerWidth - this._minRightGap;
                        if (newWidth > maxWidth) newWidth = maxWidth;
                    } catch (e) { }
                }
                if (this._leftPane && typeof this._leftPane.applyWidth === 'function') {
                    this._leftPane.applyWidth(newWidth);
                }
            };
            this._pointerUpHandler = () => {
                if (!this._dragState) return;
                const width = this._leftPane ? this._leftPane.getCurrentWidth() : null;
                if (this._leftPane && typeof this._leftPane.rememberWidth === 'function') {
                    this._leftPane.rememberWidth(width);
                }
                if (this._callbacks.onWidthCommit && typeof width === 'number') {
                    this._callbacks.onWidthCommit(width);
                }
                this._dragState = null;
                document.removeEventListener('pointermove', this._pointerMoveHandler, true);
                document.removeEventListener('pointerup', this._pointerUpHandler, true);
            };

            this._splitter.addEventListener('pointerdown', this._pointerDownHandler);
        }

        requestToggle() {
            if (this._callbacks.onToggleRequest) {
                this._callbacks.onToggleRequest(!this._collapsed);
            }
        }

        _updateToggleIcon() {
            const path = this._toggleBtn.querySelector('path');
            if (path) {
                path.setAttribute('d', this._collapsed ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6');
            }
            this._toggleBtn.setAttribute('aria-pressed', this._collapsed ? 'true' : 'false');
        }

        setCollapsed(collapsed) {
            this._collapsed = !!collapsed;
            if (this._collapsed) {
                // collapsed area slightly larger than the dot so it remains tappable visually
                this._splitter.style.flex = '0 0 16px';
                this._splitter.style.cursor = 'pointer';
                this._toggleBtn.style.opacity = '1';
                this._toggleBtn.style.background = 'rgba(255,255,255,0.08)';
            } else {
                this._splitter.style.flex = '0 0 4px';
                this._splitter.style.cursor = 'col-resize';
                this._toggleBtn.style.opacity = '0';
                this._toggleBtn.style.background = 'rgba(255,255,255,0.03)';
            }
            this._updateToggleIcon();
        }

        setPanelElement(el) {
            this._panelElement = el;
        }

        setLeftPane(leftPane) {
            this._leftPane = leftPane;
        }

        get element() {
            return this._splitter;
        }

        get toggleButton() {
            return this._toggleBtn;
        }

        destroy() {
            this._splitter.removeEventListener('pointerdown', this._pointerDownHandler);
            document.removeEventListener('pointermove', this._pointerMoveHandler, true);
            document.removeEventListener('pointerup', this._pointerUpHandler, true);
            this._dragState = null;
            this._callbacks = {};
        }
    }

    window.etr_tooltip_parts = window.etr_tooltip_parts || {};
    window.etr_tooltip_parts.TooltipSplitter = TooltipSplitter;
})();
